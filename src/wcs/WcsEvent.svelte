<script lang="ts">
  import { accountFor, ensureHandle, ensureProfile } from "../lib/accounts.svelte";
  import { blobUrl } from "../lib/pds";
  import { Config } from "../../config";
  import { initialOf, swatchFor } from "./util";
  import { verbOf } from "./activity/cards";
  import moment from "moment";

  // one activity card in the feed: something an account did that is not a post (activity/cards)
  let { ev, card, count }: { ev: any; card: any; count: number } = $props();

  const account = accountFor(ev.did);
  $effect(() => {
    void ensureProfile(account).then(() => ensureHandle(account));
  });
  const name = $derived(account.displayName || account.handle || "");
  const when = $derived(
    moment(ev.time).isBefore(moment().subtract(1, "month")) ? moment(ev.time).format("MMM D, YYYY") : moment(ev.time).fromNow(),
  );
  const media = $derived(card.image || card.cover);
  let mediaOk = $state(true);
</script>

<article class="evt" class:small={card.small} data-tone={card.tone}>
  <a class="evt-av-link" href="{Config.FRONTEND_URL}/profile/{ev.did}" tabindex="-1" aria-hidden="true">
    {#if account.avatarCid}
      <img class="evt-av" alt="" src={blobUrl(ev.did, account.avatarCid)} loading="lazy" decoding="async" />
    {:else}
      <span class="evt-av letter sw-{swatchFor(ev.did)}">{initialOf(name)}</span>
    {/if}
  </a>
  <div class="evt-body">
    <div class="evt-line">
      <a class="evt-who" href="{Config.FRONTEND_URL}/profile/{ev.did}">{name || "…"}</a>
      <span class="evt-verb">{verbOf(card, count)}</span>
      <a class="evt-when" href={card.href} target="_blank" rel="noopener">{when}</a>
      <span class="evt-app">{card.app}</span>
    </div>
    {#if !card.small}
      <a class="evt-main" href={card.href} target="_blank" rel="noopener">
        {#if media && mediaOk}
          <img class="evt-media" class:cover={!!card.cover} src={media} alt={card.imageAlt || ""} loading="lazy" decoding="async" onerror={() => (mediaOk = false)} />
        {:else if card.color}
          <span class="evt-color" style="background: {card.color}"></span>
        {:else if card.swatch}
          <span class="evt-emoji">{card.swatch}</span>
        {/if}
        <span class="evt-words">
          {#if card.title}<span class="evt-title">{card.title}</span>{/if}
          {#if card.quote}<span class="evt-quote">{card.quote}</span>{/if}
          {#if card.text}<span class="evt-text">{card.text}</span>{/if}
        </span>
      </a>
    {/if}
  </div>
</article>
