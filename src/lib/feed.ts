// The post feed of a whole PDS, newest first, without asking every account for its posts up front.
//
// listRepos gives every repository's latest revision, which is a timestamp: the time of its last write of any
// kind (a post, but also a like, a follow, a profile edit). That makes it an UPPER BOUND, and nothing more:
// a repository cannot hold a post newer than its last write. A repository that has been read partway is
// bounded the same way by the record key of the last post read so far (record keys are timestamps, and
// listRecords hands them out newest first).
//
// The rule that keeps the feed complete and in order: nothing is shown at or below a timestamp T until every
// repository whose bound is >= T has been read down to T. So a repository that only liked things today costs
// one request that finds no new post, and can never hide another repository's post. Repositories are read in
// the order of their bounds, a few at a time, and every one of them is read to its end as the reader scrolls.
//
// A post's own timestamp (createdAt) is written by the poster's device, so it can run slightly ahead of the
// server-side times it is bounded by. CLOCK_MARGIN_MS is added to every bound for that.
import { tidToMs } from "./tid";

/** Measured on 7,939 posts of a real PDS: a post's createdAt was at most 278 s ahead of its record key and
 * 0.1 s ahead of its repository's revision. Fifteen minutes is three times the worst of that. A post dated
 * further ahead than this is still shown, sorted into its place, when its repository is reached. */
export const CLOCK_MARGIN_MS = 15 * 60 * 1000;

export interface FeedItem<R> {
  did: string;
  rkey: string;
  /** the post's own timestamp, milliseconds */
  ts: number;
  record: R;
}

export interface FeedPage<R> {
  /** newest record key first */
  items: FeedItem<R>[];
  /** absent: the repository has no older posts */
  cursor?: string;
}

export type FetchPage<R> = (did: string, cursor: string | undefined) => Promise<FeedPage<R>>;

export interface FeedRepo {
  did: string;
  /** time of the repository's latest revision; Infinity if unknown (it is then read first) */
  revMs: number;
}

export interface FeedOptions {
  /** how many repositories are read at the same time */
  parallel?: number;
  marginMs?: number;
  /** posts dated after now() are left out unless showFuture is set */
  showFuture?: boolean;
  now?: () => number;
}

interface Source<R> {
  did: string;
  /** no post of this repository that has not been read yet is newer than this */
  bound: number;
  cursor: string | undefined;
  done: boolean;
  /** read, not yet handed out */
  buffer: FeedItem<R>[];
}

const keyOf = (did: string, rkey: string) => `${did}/${rkey}`;
const newestFirst = <R>(a: FeedItem<R>, b: FeedItem<R>) =>
  b.ts - a.ts || (keyOf(a.did, a.rkey) < keyOf(b.did, b.rkey) ? -1 : 1);

export class MergedFeed<R> {
  private readonly sources: Source<R>[];
  private readonly seen = new Set<string>();
  private readonly parallel: number;
  private readonly margin: number;
  private readonly showFuture: boolean;
  private readonly now: () => number;
  private queue: Promise<unknown> = Promise.resolve();
  private lowestHandedOut = Infinity;
  /** listRecords requests made so far */
  requests = 0;
  /** posts that turned up above something already handed out (their timestamp ran ahead by more than the margin) */
  late = 0;

  constructor(repos: FeedRepo[], private readonly fetchPage: FetchPage<R>, options: FeedOptions = {}) {
    this.parallel = options.parallel ?? 8;
    this.margin = options.marginMs ?? CLOCK_MARGIN_MS;
    this.showFuture = options.showFuture ?? false;
    this.now = options.now ?? Date.now;
    this.sources = repos.map((repo) => ({
      did: repo.did,
      bound: repo.revMs + this.margin,
      cursor: undefined,
      done: false,
      buffer: [],
    }));
  }

  /**
   * The next posts, newest first: at most `want`, and at least one unless every repository has been read
   * to its end. Calls are answered one after the other.
   */
  next(want: number): Promise<FeedItem<R>[]> {
    const answer = this.queue.then(() => this.take(want));
    this.queue = answer.catch(() => {});
    return answer;
  }

  /** A post that reached the page another way (live): it is not handed out again when its repository is read. */
  markSeen(did: string, rkey: string): void {
    this.seen.add(keyOf(did, rkey));
  }

  /** True once every repository has been read to its end and everything was handed out. */
  get exhausted(): boolean {
    return this.sources.every((source) => source.done && source.buffer.length === 0);
  }

  private frontier(): number {
    let frontier = -Infinity;
    for (const source of this.sources) {
      if (!source.done && source.bound > frontier) frontier = source.bound;
    }
    return frontier;
  }

  private async take(want: number): Promise<FeedItem<R>[]> {
    for (;;) {
      const frontier = this.frontier();
      // strictly above every bound: no repository can still hold a post that belongs before these
      const ready = this.sources.flatMap((source) => source.buffer.filter((item) => item.ts > frontier))
        .sort(newestFirst);
      if (ready.length > 0 || frontier === -Infinity) return this.handOut(ready.slice(0, want));
      await this.readMore();
    }
  }

  private handOut(items: FeedItem<R>[]): FeedItem<R>[] {
    const out = new Set(items);
    for (const source of this.sources) {
      if (source.buffer.some((item) => out.has(item))) source.buffer = source.buffer.filter((item) => !out.has(item));
    }
    for (const item of items) {
      if (item.ts > this.lowestHandedOut) this.late++;
    }
    if (items.length > 0) this.lowestHandedOut = Math.min(this.lowestHandedOut, items[items.length - 1].ts);
    return items;
  }

  /** Read one more page from the repositories with the highest bounds: the ones holding everything back. */
  private async readMore(): Promise<void> {
    const blocking = this.sources.filter((source) => !source.done).sort((a, b) => b.bound - a.bound)
      .slice(0, this.parallel);
    await Promise.all(blocking.map((source) => this.readPage(source)));
  }

  private async readPage(source: Source<R>): Promise<void> {
    // a failed request leaves the repository as it was (still holding the feed back) and reaches the caller:
    // skipping it could leave its posts out
    const page = await this.fetchPage(source.did, source.cursor);
    this.requests++;
    const now = this.now();
    for (const item of page.items) {
      const key = keyOf(item.did, item.rkey);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (!this.showFuture && item.ts > now) continue;
      source.buffer.push(item);
    }
    source.cursor = page.cursor;
    if (page.cursor === undefined || page.items.length === 0) {
      source.done = true;
      source.bound = -Infinity;
      return;
    }
    const lastKeyTime = tidToMs(page.items[page.items.length - 1].rkey);
    // record keys that are not timestamps say nothing about the posts not read yet: the bound stays, which
    // keeps this repository first in line until it has been read to its end
    if (lastKeyTime !== null) source.bound = Math.min(source.bound, lastKeyTime + this.margin);
  }
}
