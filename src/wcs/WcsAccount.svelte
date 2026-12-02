<script lang="ts">
  import { type Account, ensureHandle, ensureProfile } from "../lib/accounts.svelte";
  import { blobUrl } from "../lib/pds";
  import { whenVisible } from "../lib/visible";
  import { Config } from "../../config";
  import { initialOf, swatchFor } from "./util";
  const { account }: { account: Account } = $props();

  // the row is drawn at once; profile and handle are fetched when it comes near the visible part of the list
  async function load() {
    await ensureProfile(account);
    await ensureHandle(account);
  }
  const name = $derived(
    account.displayName || account.handle ||
      (account.profileLoaded && account.handleLoaded ? account.did : ""),
  );
</script>

<a class="acct" href="{Config.FRONTEND_URL}/profile/{account.did}" use:whenVisible={load}>
  {#if account.avatarCid}
    <img class="acct-av" alt="" src={blobUrl(account.did, account.avatarCid)} loading="lazy" decoding="async" />
  {:else}
    <span class="acct-av letter sw-{swatchFor(account.did)}" aria-hidden="true">{initialOf(name)}</span>
  {/if}
  <span class="acct-text">
    <span class="acct-name" class:pending={!name}>{name || "…"}</span>
    {#if account.handle && account.displayName}
      <span class="acct-handle">@{account.handle}</span>
    {/if}
  </span>
</a>
