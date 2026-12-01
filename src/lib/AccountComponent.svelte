<script lang="ts">
  import { type Account, ensureHandle, ensureProfile } from "./accounts.svelte";
  import { blobUrl } from "./pds";
  import { whenVisible } from "./visible";
  import { Config } from "../../config";
  const { account }: { account: Account } = $props();

  // the row is drawn at once; its profile is fetched when it comes near the visible part of the list,
  // and its handle only if the profile has no name to show
  async function load() {
    await ensureProfile(account);
    if (!account.displayName) await ensureHandle(account);
  }

  const name = $derived(
    account.displayName || account.handle ||
      (account.profileLoaded && account.handleLoaded ? account.did : ""),
  );
</script>

<a id="link" href="{Config.FRONTEND_URL}/profile/{account.did}" use:whenVisible={load}>
  <div id="accountContainer">
    {#if account.avatarCid}
      <img
        id="avatar"
        alt="avatar of {name}"
        src={blobUrl(account.did, account.avatarCid)}
        loading="lazy"
        decoding="async"
      />
    {:else}
      <div id="avatar" class="avatar-placeholder" aria-hidden="true"></div>
    {/if}
    <div id="accountName" class:pending={!name}>
      {name || "…"}
    </div>
  </div>
</a>

<style>
  /* every row has the avatar's box, with or without an avatar; themes size and frame #avatar */
  #avatar {
    flex: none;
  }
  .avatar-placeholder {
    box-sizing: border-box;
    background-color: rgba(127, 127, 127, 0.18);
  }
  .pending {
    opacity: 0.5;
  }
</style>
