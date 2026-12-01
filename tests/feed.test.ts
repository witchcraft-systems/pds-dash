import { CLOCK_MARGIN_MS, type FeedItem, type FeedPage, MergedFeed } from "../src/lib/feed.ts";
import { assert, assertEquals, rng, tidAt } from "./helpers.ts";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 1, 12);

interface FakePost {
  rkey: string;
  ts: number;
}

/** A PDS as the feed sees it: per repository its revision time and its posts, served in pages by record key, newest first. */
class FakePds {
  requests: string[] = [];
  failNext = new Set<string>();
  constructor(readonly repos: Map<string, { revMs: number; posts: FakePost[] }>, readonly pageSize = 5) {}

  list() {
    return [...this.repos].map(([did, repo]) => ({ did, revMs: repo.revMs }));
  }

  fetchPage = (did: string, cursor: string | undefined): Promise<FeedPage<FakePost>> => {
    this.requests.push(did);
    if (this.failNext.delete(did)) return Promise.reject(new Error("network"));
    const sorted = [...this.repos.get(did)!.posts].sort((a, b) => (a.rkey < b.rkey ? 1 : -1));
    const rest = cursor === undefined ? sorted : sorted.filter((post) => post.rkey < cursor);
    const page = rest.slice(0, this.pageSize);
    const items: FeedItem<FakePost>[] = page.map((post) => ({ did, rkey: post.rkey, ts: post.ts, record: post }));
    const more = rest.length > page.length;
    return Promise.resolve({ items, cursor: more ? page[page.length - 1].rkey : undefined });
  };

  everything(): string[] {
    return [...this.repos].flatMap(([did, repo]) => repo.posts.map((post) => ({ key: `${did}/${post.rkey}`, ts: post.ts })))
      .sort((a, b) => b.ts - a.ts || (a.key < b.key ? -1 : 1)).map((post) => post.key);
  }
}

async function drain(feed: MergedFeed<FakePost>, want = 7): Promise<FeedItem<FakePost>[]> {
  const all: FeedItem<FakePost>[] = [];
  for (;;) {
    const batch = await feed.next(want);
    if (batch.length === 0) return all;
    all.push(...batch);
  }
}

const keys = (items: FeedItem<FakePost>[]) => items.map((item) => `${item.did}/${item.rkey}`);

Deno.test("every post of every repository comes out, newest first (random repositories)", async () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const random = rng(seed);
    const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
    for (let r = 0; r < 60; r++) {
      const count = random() < 0.2 ? 0 : Math.floor(random() * 30);
      const posts: FakePost[] = [];
      let lastWrite = 0;
      for (let p = 0; p < count; p++) {
        const written = NOW - Math.floor(random() * 400 * HOUR);
        lastWrite = Math.max(lastWrite, written);
        // the post's own time: usually its key's time, sometimes a little before or after it (inside the margin)
        const drift = random() < 0.2 ? Math.floor((random() - 0.3) * CLOCK_MARGIN_MS) : 0;
        posts.push({ rkey: tidAt(written), ts: written + drift });
      }
      // the repository's last write of any kind: its last post, or a like long after it
      const revMs = random() < 0.5 ? lastWrite : Math.max(lastWrite, NOW - Math.floor(random() * 300 * HOUR));
      repos.set(`did:plc:r${r}`, { revMs, posts });
    }
    const pds = new FakePds(repos);
    const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW + HOUR, parallel: 4 });
    const out = await drain(feed);
    assertEquals(keys(out), pds.everything(), `seed ${seed}:`);
    assertEquals(feed.late, 0, `seed ${seed}: late`);
    assert(feed.exhausted);
  }
});

Deno.test("repositories that only liked things today do not hide another repository's post", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  // eight repositories wrote something minutes ago, but their newest posts are weeks old
  for (let r = 0; r < 8; r++) {
    repos.set(`did:plc:liker${r}`, {
      revMs: NOW - (r + 1) * 60_000,
      posts: [{ rkey: tidAt(NOW - (500 + r) * HOUR), ts: NOW - (500 + r) * HOUR }],
    });
  }
  // the ninth by revision holds the newest post of the whole PDS
  repos.set("did:plc:poster", { revMs: NOW - 3 * HOUR, posts: [{ rkey: tidAt(NOW - 3 * HOUR), ts: NOW - 3 * HOUR }] });
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, parallel: 8 });
  const first = await feed.next(5);
  assertEquals(keys(first)[0], `did:plc:poster/${tidAt(NOW - 3 * HOUR)}`);
  assert(pds.requests.includes("did:plc:poster"), "the poster was read before anything was shown");
  assertEquals(keys([...first, ...await drain(feed)]), pds.everything());
});

Deno.test("nothing is shown below a time while a repository that could hold something newer is unread", async () => {
  const random = rng(42);
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  for (let r = 0; r < 40; r++) {
    const posts = Array.from({ length: Math.floor(random() * 12) }, () => {
      const written = NOW - Math.floor(random() * 200 * HOUR);
      return { rkey: tidAt(written), ts: written };
    });
    repos.set(`did:plc:r${r}`, { revMs: NOW - Math.floor(random() * HOUR), posts });
  }
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, parallel: 3 });
  for (;;) {
    const batch = await feed.next(4);
    if (batch.length === 0) break;
    const lowest = batch[batch.length - 1].ts;
    for (const [did, repo] of repos) {
      if (!pds.requests.includes(did)) {
        assert(repo.revMs + CLOCK_MARGIN_MS < lowest, `${did} was unread while posts down to ${lowest} were shown`);
      }
    }
  }
});

Deno.test("the first posts need only the repositories that were written recently", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  for (let r = 0; r < 100; r++) {
    const last = NOW - (r + 1) * 24 * HOUR; // one repository a day, going back
    repos.set(`did:plc:r${r}`, { revMs: last, posts: [{ rkey: tidAt(last), ts: last }, { rkey: tidAt(last - HOUR), ts: last - HOUR }] });
  }
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, parallel: 8 });
  const first = await feed.next(1);
  assertEquals(first.length, 1);
  assert(pds.requests.length <= 8, `${pds.requests.length} requests for the first post of 100 repositories`);
});

Deno.test("a post dated a little ahead of its repository's last write (inside the margin) keeps its place", async () => {
  const MIN = 60_000;
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  repos.set("did:plc:a", { revMs: NOW - HOUR, posts: [{ rkey: tidAt(NOW - 175 * MIN), ts: NOW - 175 * MIN }] });
  // written three hours ago by a device whose clock ran ten minutes fast, and silent since:
  // its post belongs above a's, although its repository's revision is older than a's post
  repos.set("did:plc:fast", { revMs: NOW - 180 * MIN, posts: [{ rkey: tidAt(NOW - 180 * MIN), ts: NOW - 170 * MIN }] });
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, parallel: 1 });
  const out = await drain(feed, 1);
  assertEquals(keys(out).map((key) => key.split("/")[0]), ["did:plc:fast", "did:plc:a"]);
  assertEquals(feed.late, 0);
});

Deno.test("a post dated ahead by more than the margin is not lost: it comes out when its repository is reached, and is counted", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  repos.set("did:plc:a", { revMs: NOW - HOUR, posts: [{ rkey: tidAt(NOW - 10 * HOUR), ts: NOW - 10 * HOUR }] });
  // written two days ago, dated two hours ago, silent since
  repos.set("did:plc:skewed", { revMs: NOW - 48 * HOUR, posts: [{ rkey: tidAt(NOW - 48 * HOUR), ts: NOW - 2 * HOUR }] });
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, parallel: 1 });
  const out = await drain(feed, 1);
  assertEquals(out.length, 2);
  assertEquals(feed.late, 1); // the page keeps its list sorted, so it still lands in its place
});

Deno.test("record keys that are not timestamps: the repository is read to its end before older posts are shown", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  repos.set("did:plc:odd", {
    revMs: NOW,
    posts: ["zeta", "alpha", "mid", "beta", "omega", "kappa", "delta"].map((rkey, i) => ({ rkey, ts: NOW - (i * 37 % 7) * HOUR })),
  });
  repos.set("did:plc:plain", { revMs: NOW - 2 * HOUR, posts: [{ rkey: tidAt(NOW - 2 * HOUR), ts: NOW - 2 * HOUR }] });
  const pds = new FakePds(repos, 2);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW + 1 });
  assertEquals(keys(await drain(feed, 3)), pds.everything());
});

Deno.test("a failed request holds the feed back instead of skipping the repository", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  repos.set("did:plc:a", { revMs: NOW, posts: [{ rkey: tidAt(NOW - HOUR), ts: NOW - HOUR }] });
  repos.set("did:plc:b", { revMs: NOW, posts: [{ rkey: tidAt(NOW - 2 * HOUR), ts: NOW - 2 * HOUR }] });
  const pds = new FakePds(repos);
  pds.failNext.add("did:plc:a");
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW });
  let failed = false;
  await feed.next(5).catch(() => (failed = true));
  assert(failed, "the failure reaches the caller");
  assertEquals(keys(await drain(feed)), pds.everything());
});

Deno.test("posts dated in the future are left out unless asked for; live posts are not repeated", async () => {
  const posts = [
    { rkey: tidAt(NOW - HOUR), ts: NOW + 5 * HOUR },
    { rkey: tidAt(NOW - 2 * HOUR), ts: NOW - 2 * HOUR },
    { rkey: tidAt(NOW - 3 * HOUR), ts: NOW - 3 * HOUR },
  ];
  const make = () => new FakePds(new Map([["did:plc:a", { revMs: NOW, posts }]]));
  let pds = make();
  let feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW });
  assertEquals((await drain(feed)).length, 2);
  pds = make();
  feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW, showFuture: true });
  assertEquals((await drain(feed)).length, 3);
  pds = make();
  feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW });
  feed.markSeen("did:plc:a", posts[1].rkey);
  assertEquals(keys(await drain(feed)), [`did:plc:a/${posts[2].rkey}`]);
});

Deno.test("calls made at the same time each get their own posts", async () => {
  const repos = new Map<string, { revMs: number; posts: FakePost[] }>();
  for (let r = 0; r < 10; r++) {
    repos.set(`did:plc:r${r}`, {
      revMs: NOW,
      posts: Array.from({ length: 9 }, (_, p) => ({ rkey: tidAt(NOW - (r * 10 + p + 1) * 60_000), ts: NOW - (r * 10 + p + 1) * 60_000 })),
    });
  }
  const pds = new FakePds(repos);
  const feed = new MergedFeed<FakePost>(pds.list(), pds.fetchPage, { now: () => NOW });
  const batches = await Promise.all([feed.next(10), feed.next(10), feed.next(10)]);
  const rest = await drain(feed);
  assertEquals(keys([...batches.flat(), ...rest]), pds.everything());
});
