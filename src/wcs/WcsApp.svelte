<script lang="ts">
  import "./base.css";
  import "./wcs.css";
  import WcsPost from "./WcsPost.svelte";
  import WcsAccount from "./WcsAccount.svelte";
  import WcsEvent from "./WcsEvent.svelte";
  import { loadRecent } from "./activity/events";
  import { cardsFor, isKnown } from "./activity/cards";
  import InfiniteLoading from "svelte-infinite-loading";
  import { followLive, getNextPosts, Post } from "../lib/pdsfetch";
  import { type Account, loadAccounts } from "../lib/accounts.svelte";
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

  // always newest first, whatever order the posts arrive in
  let posts: Post[] = $state([]);
  const addPosts = (incoming: Post[]) => {
    const byKey = new Map(posts.map((post) => [post.key, post]));
    for (const post of incoming) byKey.set(post.key, post);
    posts = [...byKey.values()].sort(
      (a, b) => b.timestamp - a.timestamp || (a.key < b.key ? -1 : 1),
    );
  };

  // activity that is not a post (plays, repos, chats, …: activity/cards), mixed into the feed by time.
  // the last day, from repo diffs of the most recently active accounts; then live from the event stream.
  const keepEvent = (c: string) => isKnown(c) && c !== "app.bsky.feed.post";
  let events: any[] = $state([]);
  const addEvents = (incoming: any[]) => {
    const seen = new Set(events.map((e) => e.did + "/" + e.collection + "/" + e.rkey));
    const fresh = incoming.filter((e) => !seen.has(e.did + "/" + e.collection + "/" + e.rkey));
    if (fresh.length) events = [...events, ...fresh].sort((a, b) => b.time - a.time);
  };
  loadRecent(Config.PDS_URL, { hours: 24, accounts: 16, keep: keepEvent, onProgress: (list: any[]) => addEvents(list) })
    .then(addEvents, (error: unknown) => console.warn("activity:", error));
  async function liveRecord(did: string, collection: string, rkey: string) {
    if (!keepEvent(collection)) return;
    try {
      const u = new URL(Config.PDS_URL + "/xrpc/com.atproto.repo.getRecord");
      u.search = new URLSearchParams({ repo: did, collection, rkey }).toString();
      const res = await fetch(u);
      if (!res.ok) return;
      const { value, cid } = await res.json();
      const { eventTime } = await import("./activity/events");
      addEvents([{ did, collection, rkey, cid, record: value, time: eventTime(value, rkey) }]);
    } catch (error) {
      console.warn("live activity:", error);
    }
  }

  // the feed: posts, and activity cards no older than the oldest post loaded (so scrolling stays in order)
  const ctx = { pds: Config.PDS_URL, frontend: Config.FRONTEND_URL };
  const items = $derived.by(() => {
    const floor = posts.length ? posts[posts.length - 1].timestamp : -Infinity;
    const cards = cardsFor(events.filter((e) => e.time >= floor), ctx, Infinity, posts.length).map((c: any) => ({
      kind: "event" as const, key: "e:" + c.ev.did + "/" + c.ev.collection + "/" + c.ev.rkey, time: c.ev.time, c,
    }));
    const ps = posts.map((p) => ({ kind: "post" as const, key: "p:" + p.key, time: p.timestamp, p }));
    return [...ps, ...cards].sort((a, b) => b.time - a.time);
  });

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

  onMount(() => {
    getNextPosts().then(addPosts, (error) => console.error("posts:", error));
    return followLive({
      post: (post) => addPosts([post]),
      postDeleted: (key) => {
        posts = posts.filter((post) => post.key !== key);
      },
      accountAdded: (account) => {
        if (accountsLoaded && !accounts.includes(account)) accounts = [...accounts, account];
      },
      accountRemoved: (did) => {
        accounts = accounts.filter((account) => account.did !== did);
        posts = posts.filter((post) => post.authorDid !== did);
        events = events.filter((e) => e.did !== did);
      },
      recordCreated: (did, collection, rkey) => void liveRecord(did, collection, rkey),
    });
  });

  const onInfinite = ({
    detail: { loaded, complete, error },
  }: {
    detail: { loaded: () => void; complete: () => void; error: () => void };
  }) => {
    getNextPosts().then(
      (newPosts) => {
        if (newPosts.length > 0) {
          addPosts(newPosts);
          loaded();
        } else {
          complete();
        }
      },
      (reason) => {
        // nothing is skipped: the same posts are asked for again on the next try
        console.error("posts:", reason);
        error();
      },
    );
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
        <h2 class="wcs-serif">Recent Posts</h2>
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
