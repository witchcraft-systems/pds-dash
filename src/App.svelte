<script lang="ts">
  import PostComponent from "./lib/PostComponent.svelte";
  import AccountComponent from "./lib/AccountComponent.svelte";
  import InfiniteLoading from "svelte-infinite-loading";
  import { followLive, getNextPosts, Post } from "./lib/pdsfetch";
  import { type Account, loadAccounts } from "./lib/accounts.svelte";
  import { Config } from "../config";
  import { onMount } from "svelte";

  // one request lists every account; each row then fetches its own profile when it comes into view
  let accounts: Account[] = [];
  let accountsLoaded = false;
  let accountsError: string | null = null;
  loadAccounts().then(
    (list) => {
      accounts = list;
      accountsLoaded = true;
    },
    (error) => {
      accountsError = error?.message ?? String(error);
    },
  );

  // always sorted newest first, whatever order the posts arrive in
  let posts: Post[] = [];
  const addPosts = (incoming: Post[]) => {
    const byKey = new Map(posts.map((post) => [post.key, post]));
    for (const post of incoming) byKey.set(post.key, post);
    posts = [...byKey.values()].sort(
      (a, b) => b.timestamp - a.timestamp || (a.key < b.key ? -1 : 1),
    );
  };

  let hue: number = 1;
  const cycleColors = async () => {
    while (true) {
      hue += 1;
      if (hue > 360) {
        hue = 0;
      }
      document.documentElement.style.setProperty("--primary-h", hue.toString());
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  let clickCounter = 0;
  const carameldansenfusion = async () => {
    clickCounter++;
    if (clickCounter >= 10) {
      clickCounter = 0;
      cycleColors();
    }
  };

  onMount(() => {
    // Fetch initial posts
    getNextPosts().then(addPosts, (error) => console.error("posts:", error));
    // and follow what happens on the PDS from here on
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
  // Infinite loading function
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

<main>
  <div id="Content">
    {#if accountsError}
      <p>Error: {accountsError}</p>
    {:else if !accountsLoaded}
      <p>Loading...</p>
    {:else}
      <div id="Account">
        <h1 onclick={carameldansenfusion} id="Header">ATProto PDS</h1>
        <p>Home to {accounts.length} accounts</p>
        {#if Config.ACCOUNT_URL}
          <a id="signIn" href={Config.ACCOUNT_URL}>{Config.ACCOUNT_LABEL || "Sign in"}</a>
        {/if}
        <div id="accountsList">
          {#each accounts as accountObject (accountObject.did)}
            <AccountComponent account={accountObject} />
          {/each}
        </div>
        <p>{@html Config.FOOTER_TEXT}</p>
      </div>
    {/if}

    <div id="Feed">
      <div id="spacer"></div>
      {#each posts as postObject (postObject.key)}
        <PostComponent post={postObject} />
      {/each}
        <InfiniteLoading on:infinite={onInfinite} distance={3000} />
      <div id="spacer"></div>
    </div>
  </div>
</main>

<style>

</style>
