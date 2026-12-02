<script lang="ts">
  import { Post } from "../lib/pdsfetch";
  import { blobUrl } from "../lib/pds";
  import { Config } from "../../config";
  import { initialOf, swatchFor } from "./util";
  import moment from "moment";

  let { post }: { post: Post } = $props();

  let index = $state(0);
  // the neighbouring images are fetched ahead only once the reader has started going through them
  let browsed = $state(false);
  const images = $derived(post.imagesCid ?? []);
  function step(d: number) {
    const next = index + d;
    if (next >= 0 && next < images.length) {
      index = next;
      browsed = true;
    }
  }
  $effect(() => {
    if (!browsed || images.length < 2) return;
    for (const i of [index - 1, index + 1]) {
      if (i >= 0 && i < images.length) new Image().src = blobUrl(post.authorDid, images[i]);
    }
  });

  const name = $derived(post.displayName || post.authorHandle || "");
  const when = $derived(
    moment(post.timenotstamp).isBefore(moment().subtract(1, "month"))
      ? moment(post.timenotstamp).format("MMM D, YYYY")
      : moment(post.timenotstamp).fromNow(),
  );
  const profile = $derived(`${Config.FRONTEND_URL}/profile/${post.authorDid}`);
</script>

<article class="post">
  <header class="post-head">
    <a class="post-av-link" href={profile} tabindex="-1" aria-hidden="true">
      {#if post.authorAvatarCid}
        <img class="post-av" alt="" src={blobUrl(post.authorDid, post.authorAvatarCid)} loading="lazy" decoding="async" />
      {:else}
        <span class="post-av letter sw-{swatchFor(post.authorDid)}">{initialOf(name)}</span>
      {/if}
    </a>
    <div class="post-who">
      <a class="post-name" href={profile}>{name || "…"}</a>
      {#if post.authorHandle}
        <a class="post-handle" href="{Config.FRONTEND_URL}/profile/{post.authorHandle}">@{post.authorHandle}</a>
      {/if}
    </div>
    <a class="post-when" href="{profile}/post/{post.recordName}">{when}</a>
  </header>

  {#if post.replyingUri || post.quotingUri}
    <div class="post-tags">
      {#if post.replyingUri}
        <a class="tag" href="{Config.FRONTEND_URL}/profile/{post.replyingUri.repo}/post/{post.replyingUri.rkey}"><span class="tag-k">↳</span>reply</a>
      {/if}
      {#if post.quotingUri}
        <a class="tag" href="{Config.FRONTEND_URL}/profile/{post.quotingUri.repo}/post/{post.quotingUri.rkey}"><span class="tag-k">❝</span>quote</a>
      {/if}
    </div>
  {/if}

  {#if post.text}<div class="post-text">{post.text}</div>{/if}

  {#if images.length > 0}
    <figure class="post-media">
      <img
        alt="image {index + 1} of {images.length}"
        src={blobUrl(post.authorDid, images[index])}
        loading="lazy"
        decoding="async"
      />
      {#if images.length > 1}
        <div class="media-bar">
          <button type="button" onclick={() => step(-1)} disabled={index === 0} aria-label="previous image">←</button>
          <span class="media-count">{index + 1} / {images.length}</span>
          <button type="button" onclick={() => step(1)} disabled={index === images.length - 1} aria-label="next image">→</button>
        </div>
      {/if}
    </figure>
  {/if}
  {#if post.videosLinkCid}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video class="post-video" src={blobUrl(post.authorDid, post.videosLinkCid)} preload="metadata" controls></video>
  {/if}
  {#if post.gifLink}
    <img class="post-gif" src={post.gifLink} alt="gif" loading="lazy" decoding="async" />
  {/if}
</article>
