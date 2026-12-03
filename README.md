# pds-dash

a frontend dashboard with stats for your ATProto PDS.

## setup

### prerequisites

- [deno](https://deno.com/manual/getting_started/installation)

### installing

clone the repo, copy `config.ts.example` to `config.ts` and edit it to your liking.

then, install dependencies using deno:

```sh
deno install
```

### development server

local develompent server with hot reloading:

```sh
deno task dev
```

### building

to build the optimized bundle run:

```sh
deno task build
```

the output will be in the `dist/` directory.

## how it loads

Everything comes from the PDS itself, in the browser: no AppView, no CDN, no directory lookups, no server of its own.

- **Accounts.** One `com.atproto.sync.listRepos` request lists every active account, and the list is drawn at once,
  each row with a fixed square box for its avatar. A row's profile (`getRecord`) is fetched when the row comes near
  the visible part of the page, a few at a time; its handle (`describeRepo`) only if it has no display name.
  Avatars and post images are the original blobs (`com.atproto.sync.getBlob`), loaded lazily.
- **Posts.** `listRepos` also gives every repository's latest revision, which is the time of its last write of any
  kind. That is an upper bound: a repository cannot hold a post newer than its last write. The feed reads
  repositories in the order of those bounds and shows nothing at or below a time until every repository that could
  still hold a newer post has been read down to it. So the first screen costs a handful of `listRecords` requests
  instead of one per account, no post is left out, and the list is always newest first. `src/lib/feed.ts` has the
  details and `tests/feed.test.ts` the proofs.
- **Live.** The page follows the PDS's event stream (`com.atproto.sync.subscribeRepos`): new posts appear at the
  top, deleted ones disappear, profile and handle changes show up, without a reload.

## tests

```sh
deno task build   # the page
deno task test    # the feed's ordering rules, the event stream reader, TIDs
```

## deploying

we use our own CI/CD workflow at [`.forgejo/workflows/deploy.yaml`](.forgejo/workflows/deploy.yaml), but it boils down to building the project bundle and deploying it to a web server. it'll probably make more sense to host it on the same domain as your PDS, but it doesn't affect anything if you host it somewhere else.

## configuring

[`config.ts`](config.ts) is the main configuration file, you can find more information in the file itself.

## theming

themes are located in the `themes/` directory, you can create your own theme by copying one of the existing themes and modifying it to your liking.

currently, the name of the theme is determined by the directory name, and the theme itself is defined in `theme.css` inside that directory.

you can switch themes by changing the `theme` property in `config.ts`.

the favicon is located at [`public/favicon.ico`](public/favicon.ico)

## customizing beyond a theme

a deployment can bring more than a stylesheet without touching this repository. these paths are ignored by git
here and picked up at build time when they exist:

- `src/custom/App.svelte`: a layout of its own, mounted instead of the default app (it can import from `src/lib`)
- `custom/head.html`: extra `<head>` lines; a `<title>` in it replaces the default title
- `themes/<name>/` and `public/…`: extra themes and static files (a favicon, a link-preview image…)

we keep ours in a separate repository and lay it over the checkout before building (see the deploy workflow).

## license

MIT
