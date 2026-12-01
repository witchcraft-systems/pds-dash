<script lang="ts">
  import { Post } from "./pdsfetch";
  import { blobUrl } from "./pds";
  import { Config } from "../../config";
  import moment from "moment";

  let { post }: { post: Post } = $props();

  // State for image carousel
  let currentImageIndex = $state(0);
  // the neighbouring images are fetched ahead only once the reader has started going through them:
  // these are the original files, and most posts are scrolled past
  let browsed = $state(false);

  // Functions to navigate carousel
  function nextImage() {
    if (post.imagesCid && currentImageIndex < post.imagesCid.length - 1) {
      currentImageIndex++;
      browsed = true;
    }
  }

  function prevImage() {
    if (currentImageIndex > 0) {
      currentImageIndex--;
      browsed = true;
    }
  }

  // Function to preload an image
  function preloadImage(index: number): void {
    if (!post.imagesCid || index < 0 || index >= post.imagesCid.length) return;

    const img = new Image();
    img.src = blobUrl(post.authorDid, post.imagesCid[index]);
  }

  // Preload adjacent images when current index changes
  $effect(() => {
    if (browsed && post.imagesCid && post.imagesCid.length > 1) {
      // Preload next image if available
      if (currentImageIndex < post.imagesCid.length - 1) {
        preloadImage(currentImageIndex + 1);
      }

      // Preload previous image if available
      if (currentImageIndex > 0) {
        preloadImage(currentImageIndex - 1);
      }
    }
  });
</script>

<div id="postContainer">
  <div id="postHeader">
    {#if post.authorAvatarCid}
      <img
        id="avatar"
        src={blobUrl(post.authorDid, post.authorAvatarCid)}
        alt="avatar of {post.displayName || post.authorHandle}"
        loading="lazy"
        decoding="async"
      />
    {:else}
      <div id="avatar" class="avatar-placeholder" aria-hidden="true"></div>
    {/if}
    <div id="headerText">
      <a id="displayName" href="{Config.FRONTEND_URL}/profile/{post.authorDid}"
        >{post.displayName || post.authorHandle || "…"}</a
      >
      <p id="handle">
        {#if post.authorHandle}
          <a href="{Config.FRONTEND_URL}/profile/{post.authorHandle}"
            >@{post.authorHandle}</a
          >
        {/if}

        <a
          id="postLink"
          href="{Config.FRONTEND_URL}/profile/{post.authorDid}/post/{post.recordName}"
          >{moment(post.timenotstamp).isBefore(moment().subtract(1, "month"))
            ? moment(post.timenotstamp).format("MMM D, YYYY")
            : moment(post.timenotstamp).fromNow()}</a
        >
      </p>
    </div>
  </div>
  <div id="postContent">
    {#if post.replyingUri}
      <a
        id="replyingText"
        href="{Config.FRONTEND_URL}/profile/{post.replyingUri.repo}/post/{post
          .replyingUri.rkey}">replying to {post.replyingUri.repo}</a
      >
    {/if}
    {#if post.quotingUri}
      <a
        id="quotingText"
        href="{Config.FRONTEND_URL}/profile/{post.quotingUri.repo}/post/{post
          .quotingUri.rkey}">quoting {post.quotingUri.repo}</a
      >
    {/if}
    <div id="postText">{post.text}</div>
    {#if post.imagesCid && post.imagesCid.length > 0}
      <div id="carouselContainer">
        <img
          id="embedImages"
          alt="Post Image {currentImageIndex + 1} of {post.imagesCid.length}"
          src={blobUrl(post.authorDid, post.imagesCid[currentImageIndex])}
          loading="lazy"
          decoding="async"
        />

        {#if post.imagesCid.length > 1}
          <div id="carouselControls">
            <button
              id="prevBtn"
              onclick={prevImage}
              disabled={currentImageIndex === 0}>←</button
            >
            <div id="carouselIndicators">
              {#each post.imagesCid as _, i}
                <div
                  class="indicator {i === currentImageIndex ? 'active' : ''}"
                ></div>
              {/each}
            </div>
            <button
              id="nextBtn"
              onclick={nextImage}
              disabled={currentImageIndex === post.imagesCid.length - 1}
              >→</button
            >
          </div>
        {/if}
      </div>
    {/if}
    {#if post.videosLinkCid}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video
        id="embedVideo"
        src={blobUrl(post.authorDid, post.videosLinkCid)}
        preload="metadata"
        controls
      ></video>
    {/if}
    {#if post.gifLink}
      <img
        id="embedVideo"
        src="{post.gifLink}"
        alt="Post GIF"
        loading="lazy"
        decoding="async"
      />
    {/if}
  </div>
</div>

<style>
  /* the avatar's box is always there, with or without an avatar; themes size and frame #avatar */
  #avatar {
    flex: none;
  }
  .avatar-placeholder {
    box-sizing: border-box;
    background-color: rgba(127, 127, 127, 0.18);
  }
</style>
