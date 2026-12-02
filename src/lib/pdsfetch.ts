// The page's data, all of it from the PDS itself: the post feed (feed.ts decides what to read and when),
// and the live changes (firehose.ts).
import "@atcute/bluesky/lexicons";
import type { AppBskyFeedPost } from "@atcute/client/lexicons";
import { Config } from "../../config";
import {
  type Account,
  accountFor,
  ensureHandle,
  ensureProfile,
  handleChanged,
  isKnownAccount,
  loadAccounts,
  profileChanged,
} from "./accounts.svelte";
import { type FeedItem, MergedFeed } from "./feed";
import { followRepoEvents } from "./firehose";
import { getPost, listPosts, type PdsRecord, rkeyOf } from "./pds";
import { tidToMs } from "./tid";

interface atUriObject {
  repo: string;
  collection: string;
  rkey: string;
}

const processAtUri = (aturi: string): atUriObject => {
  const parts = aturi.split("/");
  return {
    repo: parts[2],
    collection: parts[3],
    rkey: parts[4],
  };
};

class Post {
  /** the author's account: its name, handle and avatar fill in when they have been fetched */
  author: Account;
  postCid: string;
  recordName: string;
  text: string;
  timestamp: number;
  timenotstamp: string;
  quotingUri: atUriObject | null;
  replyingUri: atUriObject | null;
  imagesCid: string[] | null;
  videosLinkCid: string | null;
  gifLink: string | null;

  get key(): string {
    return `${this.author.did}/${this.recordName}`;
  }
  get authorDid(): string {
    return this.author.did;
  }
  get authorAvatarCid(): string | null {
    return this.author.avatarCid;
  }
  get authorHandle(): string {
    return this.author.handle;
  }
  get displayName(): string {
    return this.author.displayName;
  }

  constructor(record: PdsRecord, author: Account) {
    this.postCid = record.cid;
    this.recordName = rkeyOf(record.uri);
    this.author = author;
    const post = record.value as AppBskyFeedPost.Record;
    this.timenotstamp = post.createdAt;
    this.text = post.text;
    this.timestamp = postTime(record);
    if (post.reply) {
      this.replyingUri = processAtUri(post.reply.parent.uri);
    } else {
      this.replyingUri = null;
    }
    this.quotingUri = null;
    this.imagesCid = null;
    this.videosLinkCid = null;
    this.gifLink = null;
    switch (post.embed?.$type) {
      case "app.bsky.embed.images":
        this.imagesCid = post.embed.images.map(
          (imageRecord: any) => imageRecord.image.ref.$link,
        );
        break;
      case "app.bsky.embed.video":
        this.videosLinkCid = post.embed.video.ref.$link;
        break;
      case "app.bsky.embed.record":
        this.quotingUri = processAtUri(post.embed.record.uri);
        break;
      case "app.bsky.embed.recordWithMedia":
        this.quotingUri = processAtUri(post.embed.record.record.uri);
        switch (post.embed.media.$type) {
          case "app.bsky.embed.images":
            this.imagesCid = post.embed.media.images.map(
              (imageRecord) => imageRecord.image.ref.$link,
            );

            break;
          case "app.bsky.embed.video":
            this.videosLinkCid = post.embed.media.video.ref.$link;

            break;
        }
        break;
      case "app.bsky.embed.external": // assuming that external embeds are gifs for now
        if (post.embed.external.uri.includes(".gif")) {
          this.gifLink = post.embed.external.uri;
        }
        break;
    }
  }
}

/** The post's own timestamp; its record key's time if it carries none that can be read. */
function postTime(record: PdsRecord): number {
  const created = Date.parse((record.value as { createdAt?: string })?.createdAt ?? "");
  return Number.isFinite(created) ? created : tidToMs(rkeyOf(record.uri)) ?? 0;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One page of an account's posts for the feed. A request that fails for a passing reason is tried again. */
async function fetchPage(did: string, cursor: string | undefined) {
  for (let attempt = 0;; attempt++) {
    try {
      const page = await listPosts(did, cursor, Config.MAX_POSTS);
      const items: FeedItem<PdsRecord>[] = page.records.map((record) => ({
        did,
        rkey: rkeyOf(record.uri),
        ts: postTime(record),
        record,
      }));
      return { items, cursor: page.cursor };
    } catch (error) {
      if (attempt >= 2) throw error;
      await sleep(400 * (attempt + 1));
    }
  }
}

let feed: Promise<MergedFeed<PdsRecord>> | null = null;

function theFeed(): Promise<MergedFeed<PdsRecord>> {
  feed ??= loadAccounts().then(
    (accounts) =>
      new MergedFeed<PdsRecord>(
        // a revision that is not a timestamp bounds nothing: that repository is read first
        accounts.map((account) => ({ did: account.did, revMs: tidToMs(account.rev) ?? Infinity })),
        fetchPage,
        { showFuture: Config.SHOW_FUTURE_POSTS },
      ),
    (error) => {
      feed = null;
      throw error;
    },
  );
  return feed;
}

function toPost(record: PdsRecord, did: string): Post {
  const author = accountFor(did);
  void ensureProfile(author);
  void ensureHandle(author);
  return new Post(record, author);
}

/** The next posts of the feed, newest first. An empty answer means the feed has been read to its end. */
const getNextPosts = async (): Promise<Post[]> => {
  const merged = await theFeed();
  const items = await merged.next(Config.MAX_POSTS);
  return items.map((item) => toPost(item.record, item.did));
};

interface LiveHandlers {
  /** a post was written (or rewritten) just now */
  post(post: Post): void;
  /** a post was deleted; `key` is Post.key */
  postDeleted(key: string): void;
  /** an account appeared on the PDS, or came back */
  accountAdded(account: Account): void;
  /** an account was deactivated, deleted or taken down */
  accountRemoved(did: string): void;
  /** any other record was created (optional; layouts that show more than posts use it) */
  recordCreated?(did: string, collection: string, rkey: string): void;
}

/** Follows what happens on the PDS from now on. Returns a function that stops it. */
const followLive = (handlers: LiveHandlers): () => void =>
  followRepoEvents(Config.PDS_URL, (event) => {
    if (event.kind === "identity") {
      handleChanged(event.did);
      return;
    }
    if (event.kind === "account") {
      if (!event.active) handlers.accountRemoved(event.did);
      else if (!isKnownAccount(event.did)) handlers.accountAdded(accountFor(event.did));
      return;
    }
    if (!isKnownAccount(event.did)) handlers.accountAdded(accountFor(event.did));
    for (const op of event.ops) {
      if (op.collection === "app.bsky.actor.profile" && op.rkey === "self") {
        profileChanged(event.did);
      } else if (op.collection === "app.bsky.feed.post") {
        if (op.action === "delete") {
          handlers.postDeleted(`${event.did}/${op.rkey}`);
        } else {
          void livePost(event.did, op.rkey, handlers);
        }
      } else if (op.action === "create") {
        handlers.recordCreated?.(event.did, op.collection, op.rkey);
      }
    }
  });

async function livePost(did: string, rkey: string, handlers: LiveHandlers): Promise<void> {
  try {
    const record = await getPost(did, rkey);
    if (!record) return;
    if (!Config.SHOW_FUTURE_POSTS && postTime(record) > Date.now()) return;
    (await theFeed()).markSeen(did, rkey);
    handlers.post(toPost(record, did));
  } catch (error) {
    console.warn(`live post ${did}/${rkey}:`, error);
  }
}

export { followLive, getNextPosts, Post };
