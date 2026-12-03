<script lang="ts">
  import "./base.css";
  import "./wcs.css";
  import WcsPost from "./WcsPost.svelte";
  import WcsAccount from "./WcsAccount.svelte";
  import WcsEvent from "./WcsEvent.svelte";
  import { activityFeed } from "./activity/history";
  import { eventTime } from "./activity/events";
  import { cardsFor, isKnown } from "./activity/cards";
  import InfiniteLoading from "svelte-infinite-loading";
  import { followLive, Post } from "../lib/pdsfetch";
  import { type Account, accountFor, ensureHandle, ensureProfile, loadAccounts } from "../lib/accounts.svelte";
  import { Config } from "../../config";
  import { hostOf } from "./util";
  import { onMount } from "svelte";

  const host = hostOf(Config.PDS_URL);
  document.title = `${host} · Directory`;

  // one request lists every account; each row fetches its own profile when it comes into view
  let accounts: Account[] = $state([]);
  let accountsLoaded = $state(false);
  let accountsError: string | null = $state(null);
  loadAccounts().then(
    (list) => {
      accounts = list;
      accountsLoaded = true;
    },
    (error) => {
      accountsError = error?.message ?? String(error);
    },
  );

  // the feed: posts and everything else people do (plays, repos, chats, writing, …: activity/cards), one
  // timeline, newest first, as far back as the reader scrolls. it is read like the post feed of the other
  // themes (lib/feed.ts): complete and in order (activity/history).
  let events: any[] = $state([]);
  const keyOf = (e: any) => e.did + "/" + e.collection + "/" + e.rkey;
  const addEvents = (incoming: any[]) => {
    const seen = new Set(events.map(keyOf));
    const fresh = incoming.filter((e) => !seen.has(keyOf(e)));
    if (fresh.length) events = [...events, ...fresh].sort((a, b) => b.time - a.time);
  };
  const feed = activityFeed(Config.PDS_URL, { keep: isKnown } as any);
  feed.catch((error: unknown) => console.error("feed:", error));

  const ctx = { pds: Config.PDS_URL, frontend: Config.FRONTEND_URL };
  const posts = new Map<string, Post>();
  const postOf = (e: any) => {
    const k = keyOf(e);
    let p = posts.get(k);
    if (!p) {
      // a post card shows its author's name and picture: ask for them (only once per account), as the plain feed
      // does; otherwise an author whose row in the directory was never scrolled near stays "…" forever
      const author = accountFor(e.did);
      void ensureProfile(author);
      void ensureHandle(author);
      p = new Post({ uri: `at://${e.did}/${e.collection}/${e.rkey}`, cid: e.cid, value: e.record }, author);
      posts.set(k, p);
    }
    return p;
  };
  const items = $derived(
    cardsFor(events, ctx).map((c: any) =>
      c.ev.collection === "app.bsky.feed.post"
        ? { kind: "post" as const, key: keyOf(c.ev), p: postOf(c.ev) }
        : { kind: "event" as const, key: keyOf(c.ev), c }
    ),
  );

  // a record written just now: fetched and put in its place
  async function liveRecord(did: string, collection: string, rkey: string) {
    if (!isKnown(collection)) return;
    try {
      (await feed).markSeen(did, collection, rkey);
      const u = new URL(Config.PDS_URL + "/xrpc/com.atproto.repo.getRecord");
      u.search = new URLSearchParams({ repo: did, collection, rkey }).toString();
      const res = await fetch(u);
      if (!res.ok) return;
      const { value, cid } = await res.json();
      if (!Config.SHOW_FUTURE_POSTS && eventTime(value, rkey) > Date.now() + 15 * 60e3) return;
      addEvents([{ did, collection, rkey, cid, record: value, time: eventTime(value, rkey) }]);
    } catch (error) {
      console.warn("live:", error);
    }
  }

  // palette I (default) or F, kept in localStorage like on every other surface
  let theme = $state(document.documentElement.getAttribute("data-wcs-theme") === "f" ? "f" : "i");
  function setTheme(t: string) {
    theme = t === "f" ? "f" : "i";
    document.documentElement.setAttribute("data-wcs-theme", theme);
    try {
      localStorage.setItem("wcs-theme", theme);
    } catch {
      /* private mode */
    }
  }

  // the old dashboard's secret, kept: ten clicks on the title
  let clicks = 0;
  function charm() {
    if (++clicks >= 10) {
      clicks = 0;
      document.documentElement.classList.toggle("wcs-dance");
    }
  }

  onMount(() =>
    followLive({
      post: (post) => void liveRecord(post.authorDid, "app.bsky.feed.post", post.recordName),
      postDeleted: (key) => {
        const [did, rkey] = key.split("/");
        events = events.filter((e) => !(e.did === did && e.collection === "app.bsky.feed.post" && e.rkey === rkey));
      },
      accountAdded: (account) => {
        if (accountsLoaded && !accounts.includes(account)) accounts = [...accounts, account];
      },
      accountRemoved: (did) => {
        accounts = accounts.filter((account) => account.did !== did);
        events = events.filter((e) => e.did !== did);
      },
      recordCreated: (did, collection, rkey) => void liveRecord(did, collection, rkey),
    })
  );

  // the next stretch back in time: about MAX_POSTS cards' worth (likes in a row group into one card)
  const onInfinite = async ({
    detail: { loaded, complete, error },
  }: {
    detail: { loaded: () => void; complete: () => void; error: () => void };
  }) => {
    try {
      const f = await feed;
      const target = items.length + Config.MAX_POSTS;
      let got = 0;
      while (!f.exhausted && cardsFor(events, ctx).length < target) {
        const page = await f.next(40);
        if (!page.length) break;
        got += page.length;
        addEvents(page);
      }
      if (f.exhausted) complete();
      else if (got) loaded();
      else complete();
    } catch (reason) {
      // nothing is skipped: the same records are asked for again on the next try
      console.error("feed:", reason);
      error();
    }
  };
</script>

<aside class="wcs-spine" aria-hidden="true">
  <span>+</span>
  <span class="wcs-spine-label">{host}</span>
  <span>/</span>
</aside>

<div class="wcs-page dash">
  <section class="rail" aria-labelledby="dir-title">
    <div class="rail-top">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <h1 id="dir-title" class="wcs-serif" onclick={charm}>Directory</h1>

      <div class="rail-kpis">
        <div class="kpi">
          <span class="kpi-n">{accountsLoaded ? accounts.length : "···"}</span>
          <span class="kpi-l">accounts</span>
        </div>
        {#if Config.ACCOUNT_URL}
          <a class="wcs-btn wcs-btn-ink rail-signin" href={Config.ACCOUNT_URL}>
            {Config.ACCOUNT_LABEL || "Sign in"} <span aria-hidden="true">→</span>
          </a>
        {/if}
      </div>
    </div>

    <div class="rail-list-head">
      <span class="wcs-micro">Everyone here</span>
    </div>
    <div class="rail-list" role="list">
      {#if accountsError}
        <p class="rail-msg">The accounts could not be listed: {accountsError}</p>
      {:else if !accountsLoaded}
        <p class="rail-msg">Listing the accounts…</p>
      {:else}
        {#each accounts as account (account.did)}
          <div role="listitem"><WcsAccount {account} /></div>
        {/each}
      {/if}
    </div>

    <footer class="rail-foot">{@html Config.FOOTER_TEXT}</footer>
  </section>

  <main class="feed-wrap">
    <div class="wcs-specimen astrolabe feed-astrolabe" aria-hidden="true"></div>
    <div class="wcs-specimen moth feed-moth" aria-hidden="true"></div>
    <div class="wcs-riso feed-tape" aria-hidden="true"></div>

    <header class="feed-head">
      <div class="feed-title">
        <h2 class="wcs-serif">Mana Emissions</h2>
      </div>
      <div class="wcs-theme-switch" role="group" aria-label="Palette">
        <button type="button" data-theme-pick="i" aria-pressed={theme === "i"} onclick={() => setTheme("i")} title="Palette I: verdigris and Astra Purple">I</button>
        <button type="button" data-theme-pick="f" aria-pressed={theme === "f"} onclick={() => setTheme("f")} title="Palette F: rhodamine and cryo cyan">F</button>
      </div>
    </header>

    <div class="feed">
      {#each items as item (item.key)}
        {#if item.kind === "post"}
          <WcsPost post={item.p} />
        {:else}
          <WcsEvent ev={item.c.ev} card={item.c.card} count={item.c.count} />
        {/if}
      {/each}
      <InfiniteLoading on:infinite={onInfinite} distance={3000}>
        <div slot="spinner" class="feed-msg">Gathering older posts…</div>
        <div slot="noMore" class="feed-msg">That is everything, back to the first post.</div>
        <div slot="noResults" class="feed-msg">No posts yet.</div>
        <div slot="error" class="feed-msg" let:attemptLoad>
          Older posts did not load. <button type="button" class="wcs-btn wcs-btn-ghost" onclick={attemptLoad}>Try again</button>
        </div>
      </InfiniteLoading>
    </div>
  </main>
</div>
