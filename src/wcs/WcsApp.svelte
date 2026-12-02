<script lang="ts">
  import "./base.css";
  import "./wcs.css";
  import WcsPost from "./WcsPost.svelte";
  import WcsAccount from "./WcsAccount.svelte";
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
      },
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
      <div class="rail-eyebrow">{host}</div>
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
      <span class="rail-list-n">{accountsLoaded ? accounts.length : ""}</span>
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
        <h2 class="wcs-serif">Recent</h2>
        <span class="feed-sub">newest first · new posts appear as they are made</span>
      </div>
      <div class="wcs-theme-switch" role="group" aria-label="Palette">
        <button type="button" data-theme-pick="i" aria-pressed={theme === "i"} onclick={() => setTheme("i")} title="Palette I: verdigris and Astra Purple">I</button>
        <button type="button" data-theme-pick="f" aria-pressed={theme === "f"} onclick={() => setTheme("f")} title="Palette F: rhodamine and cryo cyan">F</button>
      </div>
    </header>

    <div class="feed">
      {#each posts as post (post.key)}
        <WcsPost {post} />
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
