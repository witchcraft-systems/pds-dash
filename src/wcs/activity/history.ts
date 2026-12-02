// @ts-nocheck
// shared with witchcraft-systems-js (activity/history.js); keep the two in step
// history.js: everything the accounts of a PDS did, newest first, as far back as the reader scrolls.
// the same rule as pds-dash's post feed (src/lib/feed.ts there): listRepos' revisions are timestamps, and an
// upper bound on anything a repository holds; a repository read partway is bounded by the record key of the
// last record read. nothing at or below a time T is handed out until every repository whose bound is >= T has
// been read down to T, so the feed stays complete and in order. here each repository is itself a merge of its
// collections (the known ones it has, from describeRepo), read the same way.
import { tidTime, eventTime } from "./events";

const MARGIN = 15 * 60 * 1000; // a record's own time can run a little ahead of its key (pds-dash measured 278 s)
const keyOf = (it) => it.src + "/" + it.rkey;
const newestFirst = (a, b) => b.ts - a.ts || (keyOf(a) < keyOf(b) ? -1 : 1);

/** sources: [{ id, revMs }]; fetchPage(id, cursor) -> { items: [{ src, rkey, ts, ... }], cursor? } */
export class MergedFeed {
  constructor(sources, fetchPage, { parallel = 6, margin = MARGIN, now = Date.now } = {}) {
    this.fetchPage = fetchPage;
    this.parallel = parallel;
    this.now = now;
    this.margin = margin;
    this.sources = sources.map((s) => ({ id: s.id, bound: (s.revMs ?? Infinity) + margin, cursor: undefined, done: false, buffer: [] }));
    this.seen = new Set();
    this.queue = Promise.resolve();
  }
  next(want) {
    const answer = this.queue.then(() => this.take(want));
    this.queue = answer.catch(() => {});
    return answer;
  }
  markSeen(src, rkey) { this.seen.add(src + "/" + rkey); }
  get exhausted() { return this.sources.every((s) => s.done && s.buffer.length === 0); }
  frontier() {
    let f = -Infinity;
    for (const s of this.sources) if (!s.done && s.bound > f) f = s.bound;
    return f;
  }
  async take(want) {
    for (;;) {
      const f = this.frontier();
      const ready = this.sources.flatMap((s) => s.buffer.filter((it) => it.ts > f)).sort(newestFirst);
      if (ready.length > 0 || f === -Infinity) {
        const out = new Set(ready.slice(0, want));
        for (const s of this.sources) if (s.buffer.some((it) => out.has(it))) s.buffer = s.buffer.filter((it) => !out.has(it));
        return [...out];
      }
      const blocking = this.sources.filter((s) => !s.done).sort((a, b) => b.bound - a.bound).slice(0, this.parallel);
      await Promise.all(blocking.map((s) => this.readPage(s)));
    }
  }
  async readPage(s) {
    const page = await this.fetchPage(s.id, s.cursor);
    const now = this.now() + this.margin;
    for (const it of page.items) {
      const k = keyOf(it);
      if (this.seen.has(k)) continue;
      this.seen.add(k);
      if (it.ts > now) continue; // dated in the future
      s.buffer.push(it);
    }
    s.cursor = page.cursor;
    if (page.cursor === undefined || page.items.length === 0) { s.done = true; s.bound = -Infinity; return; }
    const t = tidTime(page.items[page.items.length - 1].rkey);
    if (t !== null) s.bound = Math.min(s.bound, t + this.margin);
  }
}

async function getJson(pds, method, params) {
  const u = new URL(pds + "/xrpc/" + method);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(method + " " + r.status);
  return r.json();
}

/**
 * the activity feed of a PDS: keep(collection) says which collections count. items:
 * { did, collection, rkey, cid, record, time }. next(n) gives the next n, newest first.
 * markSeen(did, collection, rkey): a record that came in live is not handed out again.
 */
export async function activityFeed(pds, { keep, pageSize = 50, parallel = 6 } = {}) {
  const repos = [];
  let cursor;
  do {
    const page = await getJson(pds, "com.atproto.sync.listRepos", { limit: 1000, cursor });
    for (const r of page.repos || []) if (r.active !== false) repos.push({ id: r.did, revMs: tidTime(r.rev) ?? Infinity });
    cursor = page.repos?.length ? page.cursor : undefined;
  } while (cursor);

  // one repository: a merged feed of its known collections, built when the repository is first read
  const inner = new Map();
  const innerFeed = async (did, revMs) => {
    if (!inner.has(did)) {
      inner.set(did, (async () => {
        const desc = await getJson(pds, "com.atproto.repo.describeRepo", { repo: did });
        const cols = (desc.collections || []).filter(keep);
        return new MergedFeed(cols.map((c) => ({ id: c, revMs })), async (collection, cur) => {
          const page = await getJson(pds, "com.atproto.repo.listRecords", { repo: did, collection, limit: pageSize, cursor: cur });
          const items = (page.records || []).map((rec) => {
            const rkey = rec.uri.slice(rec.uri.lastIndexOf("/") + 1);
            return { src: did + "|" + collection, did, collection, rkey, cid: rec.cid, record: rec.value, ts: eventTime(rec.value, rkey) };
          });
          return { items, cursor: page.records?.length ? page.cursor : undefined };
        }, { parallel: 4 });
      })());
    }
    return inner.get(did);
  };
  const revOf = new Map(repos.map((r) => [r.id, r.revMs]));
  const outer = new MergedFeed(repos, async (did, cur) => {
    let feed;
    try { feed = await innerFeed(did, revOf.get(did)); } catch (e) { return { items: [] }; } // an account that can't be described has nothing to show
    const items = await feed.next(pageSize);
    return { items, cursor: feed.exhausted ? undefined : "more" };
  }, { parallel });

  return {
    accounts: repos.length,
    async next(n) {
      const items = await outer.next(n);
      return items.map((it) => ({ did: it.did, collection: it.collection, rkey: it.rkey, cid: it.cid, record: it.record, time: it.ts }));
    },
    markSeen(did, collection, rkey) {
      outer.markSeen(did + "|" + collection, rkey);
      inner.get(did)?.then((f) => f.markSeen(did + "|" + collection, rkey), () => {});
    },
    get exhausted() { return outer.exhausted; },
  };
}
