// @ts-nocheck
// shared with witchcraft-systems-js (activity/cards.js); keep the two in step
// cards.js: which records are events worth a card, and what each card says. a record of a collection
// not listed here is not shown. describe() returns null for those, and for records it cannot read.
// a card: { app, tone: pri|sec|pip|ter, verb, title?, text?, quote?, image?, cover?, swatch?, href, small? }
import { blobUrl } from "./events";

const str = (v, max = 280) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const first = (...vs) => vs.find((v) => typeof v === "string" && v.trim()) || "";
const atParts = (uri) => { const m = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)/.exec(uri || ""); return m ? { repo: m[1], collection: m[2], rkey: m[3] } : null; };
const minutes = (s) => { const m = Math.round(Number(s) / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + " min" : ""}`.trim() : `${m} min`; };
const mbid = (v) => str(v).replace(/^mbid:/, "");
const artists = (r) => (Array.isArray(r.artists) ? r.artists.map((a) => a?.artistName || a?.name).filter(Boolean).join(", ") : "") || str(r.artist);
const pixelColors = ["#ffffff", "#e4e4e4", "#888888", "#222222", "#ffa7d1", "#e50000", "#e59500", "#a06a42", "#e5d900", "#94e044", "#02be01", "#00d3dd", "#0083c7", "#0000ea", "#cf6ee4", "#820080"];

/** the record's own page: the app's when we know it, else a record viewer */
const viewer = (ev) => `https://pdsls.dev/at://${ev.did}/${ev.collection}/${ev.rkey}`;

const KINDS = {
  "app.bsky.feed.post": (r, ev, c) => {
    const imgs = r.embed?.images || r.embed?.media?.images || [];
    const reply = !!r.reply;
    return { app: "Bluesky", tone: "pri", verb: reply ? "replied" : r.embed?.record || r.embed?.media ? "quoted a post" : "posted", text: str(r.text, 300), image: imgs[0]?.image ? blobUrl(c.pds, ev.did, imgs[0].image) : null, imageAlt: str(imgs[0]?.alt, 200), href: `${c.frontend}/profile/${ev.did}/post/${ev.rkey}` };
  },
  "app.bsky.feed.repost": (r, ev, c) => { const p = atParts(r.subject?.uri); return { app: "Bluesky", tone: "pri", verb: "reposted a post", href: p ? `${c.frontend}/profile/${p.repo}/post/${p.rkey}` : viewer(ev), lookup: p ? { kind: "post", subject: r.subject.uri } : undefined }; },
  "app.bsky.feed.like": (r, ev, c) => { const p = atParts(r.subject?.uri); return p?.collection === "app.bsky.feed.post" ? { app: "Bluesky", tone: "pri", verb: "liked a post", small: true, href: `${c.frontend}/profile/${p.repo}/post/${p.rkey}` } : null; },
  "app.bsky.graph.follow": (r, ev, c) => ({ app: "Bluesky", tone: "pri", verb: "followed someone", href: `${c.frontend}/profile/${r.subject}`, lookup: { kind: "profile", subject: r.subject } }),
  "app.bsky.actor.status": (r, ev, c) => ({ app: "Bluesky", tone: "ter", verb: "went live", title: first(r.embed?.external?.title), text: str(r.embed?.external?.description, 140), href: first(r.embed?.external?.uri) || `${c.frontend}/profile/${ev.did}` }),
  "app.bsky.feed.generator": (r, ev, c) => ({ app: "Bluesky", tone: "pri", verb: "made a feed", title: str(r.displayName, 80), text: str(r.description, 160), href: `${c.frontend}/profile/${ev.did}/feed/${ev.rkey}` }),
  "app.bsky.graph.list": (r, ev, c) => (r.purpose === "app.bsky.graph.defs#curatelist" ? { app: "Bluesky", tone: "pri", verb: "made a list", title: str(r.name, 80), text: str(r.description, 160), href: `${c.frontend}/profile/${ev.did}/lists/${ev.rkey}` } : null),
  "app.bsky.graph.starterpack": (r, ev, c) => ({ app: "Bluesky", tone: "pri", verb: "made a starter pack", title: str(r.name, 80), href: `${c.frontend}/starter-pack/${ev.did}/${ev.rkey}` }),

  "fm.teal.feed.play": (r, ev) => ({ app: "teal.fm", tone: "sec", verb: "listened to", title: str(r.trackName, 120), text: artists(r), cover: mbid(r.releaseMbId) ? `https://coverartarchive.org/release/${mbid(r.releaseMbId)}/front-250` : null, href: first(r.originUrl, r.originUri) || viewer(ev) }),
  "app.rocksky.scrobble": (r, ev) => ({ app: "Rocksky", tone: "sec", verb: "listened to", title: str(r.title, 120), text: artists(r), cover: first(r.albumArtUrl) || null, href: first(r.spotifyLink) || viewer(ev) }),
  "app.rocksky.shout": (r, ev) => ({ app: "Rocksky", tone: "sec", verb: "shouted", text: str(r.message, 200), href: viewer(ev) }),
  "fm.atradio.favorite": (r, ev) => ({ app: "atradio", tone: "sec", verb: "saved a station", title: str(r.station?.name, 80), text: str(r.station?.genre, 80), href: first(r.station?.homepage) || viewer(ev) }),

  "sh.tangled.repo": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "made a repository", title: first(r.name, r.description && ev.rkey), text: str(r.description, 160), href: viewer(ev) }),
  "sh.tangled.feed.star": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "starred a repository", href: viewer(ev), lookup: { kind: "tangled-repo", subject: r.subject } }),
  "sh.tangled.repo.issue": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "opened an issue", title: str(r.title, 120), text: str(r.body, 160), href: viewer(ev) }),
  "sh.tangled.repo.pull": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "opened a pull request", title: str(r.title, 120), text: str(r.body, 160), href: viewer(ev) }),
  "sh.tangled.repo.issue.comment": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "commented on an issue", text: str(r.body, 200), href: viewer(ev) }),
  "sh.tangled.feed.comment": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "commented", text: first(str(r.body?.text, 200), str(r.body, 200)), href: viewer(ev) }),
  "sh.tangled.string": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "shared a string", title: first(r.filename, r.name), text: str(r.description, 140), href: viewer(ev) }),
  "org.tangled.feed.star": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "starred a repository", href: viewer(ev), lookup: { kind: "tangled-repo", subject: r.subject } }),
  "org.tangled.snippet.string": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "shared a snippet", title: str(r.snippet?.name, 80), text: str(r.description, 140), href: viewer(ev) }),
  "org.tangled.feed.comment": (r, ev) => ({ app: "Tangled", tone: "pip", verb: "commented", text: str(r.body?.text, 200), href: viewer(ev) }),

  "place.stream.chat.message": (r, ev) => ({ app: "Streamplace", tone: "ter", verb: "chatted", text: str(r.text, 200), href: r.streamer ? `https://stream.place/${r.streamer}` : viewer(ev) }),
  "place.stream.livestream": (r, ev) => ({ app: "Streamplace", tone: "ter", verb: "went live", title: str(r.title, 120), href: first(r.url) || `https://stream.place/${ev.did}` }),

  "at.margin.annotation": (r, ev) => ({ app: "Margin", tone: "sec", verb: "annotated", text: str(r.body?.value, 200), quote: str(r.target?.selector?.exact, 140), href: viewer(ev) }),
  "at.margin.note": (r, ev) => ({ app: "Margin", tone: "sec", verb: r.motivation === "bookmarking" ? "bookmarked" : "noted", title: str(r.target?.title, 120), text: str(r.body?.value, 160), href: first(r.target?.source) || viewer(ev) }),
  "network.cosmik.card": (r, ev) => (r.content?.metadata ? { app: "Semble", tone: "sec", verb: "saved", title: str(r.content.metadata.title, 120), text: str(r.content.metadata.siteName, 80), href: first(r.content.url, r.url) || viewer(ev) } : null),
  "fyi.unravel.frontpage.post": (r, ev) => ({ app: "Frontpage", tone: "sec", verb: "shared", title: str(r.title, 140), href: first(r.url) || viewer(ev) }),
  "fyi.unravel.frontpage.comment": (r, ev) => ({ app: "Frontpage", tone: "sec", verb: "commented", text: str(r.content, 200), href: viewer(ev) }),

  "com.whtwnd.blog.entry": (r, ev) => (r.visibility && r.visibility !== "public" ? null : { app: "WhiteWind", tone: "pri", verb: "wrote", title: str(r.title, 140), href: `https://whtwnd.com/${ev.did}/${ev.rkey}` }),
  "app.greengale.document": (r, ev) => ({ app: "GreenGale", tone: "pri", verb: "wrote", title: str(r.title, 140), href: viewer(ev) }),
  "pub.leaflet.document": (r, ev) => ({ app: "Leaflet", tone: "pri", verb: "published", title: str(r.title, 140), text: str(r.description, 160), href: viewer(ev) }),
  "site.standard.document": (r, ev) => ({ app: "Standard", tone: "pri", verb: "published", title: str(r.title, 140), text: str(r.description, 160), href: viewer(ev) }),
  "pub.leaflet.comment": (r, ev) => ({ app: "Leaflet", tone: "pri", verb: "commented", text: str(r.plaintext, 200), href: viewer(ev) }),
  "wiki.lichen.note": (r, ev) => ({ app: "Lichen", tone: "pri", verb: "wrote a note", title: str(r.title, 120), href: viewer(ev) }),
  "xyz.atbbs.post": (r, ev) => ({ app: "atbbs", tone: "pip", verb: "posted", title: str(r.title, 120), text: str(r.body, 160), href: viewer(ev) }),
  "community.nooki.posts": (r, ev) => ({ app: "Nooki", tone: "pip", verb: "posted", title: str(r.title, 120), text: str(r.content, 160), href: viewer(ev) }),

  "social.grain.photo": (r, ev, c) => ({ app: "Grain", tone: "pri", verb: "posted a photo", image: r.photo ? blobUrl(c.pds, ev.did, r.photo) : null, imageAlt: str(r.alt, 200), href: viewer(ev) }),
  "social.grain.gallery": (r, ev) => ({ app: "Grain", tone: "pri", verb: "made a gallery", title: str(r.title, 120), text: str(r.description, 140), href: viewer(ev) }),
  "blue.flashes.feed.post": (r, ev, c) => { const img = r.embed?.images?.[0]?.image || r.images?.[0]?.image; return { app: "Flashes", tone: "pri", verb: "posted a photo", text: str(r.text, 160), image: img ? blobUrl(c.pds, ev.did, img) : null, href: viewer(ev) }; },
  "com.shinolabs.pinksea.oekaki": (r, ev, c) => ({ app: "PinkSea", tone: "ter", verb: r.inResponseTo ? "drew a reply" : "drew something", image: r.image?.blob ? blobUrl(c.pds, ev.did, r.image.blob) : null, imageAlt: str(r.image?.imageLink?.alt, 200), href: viewer(ev) }),
  "pet.nkp.drawing": (r, ev, c) => ({ app: "nkp.pet", tone: "ter", verb: "drew something", title: str(r.title, 120), image: r.image ? blobUrl(c.pds, ev.did, r.image) : null, href: viewer(ev) }),
  "pet.nkp.guestbook.sign": (r, ev) => ({ app: "nkp.pet", tone: "ter", verb: "signed a guestbook", text: str(r.message, 200), href: viewer(ev) }),

  "community.lexicon.calendar.event": (r, ev) => ({ app: "Events", tone: "ter", verb: "made an event", title: str(r.name, 120), text: str(r.description, 140), href: viewer(ev) }),
  "community.lexicon.calendar.rsvp": (r, ev) => { const s = String(r.status || "").split("#")[1]; return { app: "Events", tone: "ter", verb: s === "notgoing" ? "can't make an event" : s === "interested" ? "is interested in an event" : "is going to an event", href: viewer(ev), lookup: r.subject?.uri ? { kind: "calendar-event", subject: r.subject.uri } : undefined }; },

  "buzz.bookhive.book": (r, ev, c) => { const s = String(r.status || "").split("#")[1]; return { app: "Bookhive", tone: "sec", verb: s === "finished" ? "finished reading" : s === "reading" ? "is reading" : s === "wantToRead" ? "wants to read" : "shelved", title: str(r.title, 120), text: str(r.authors, 100), cover: r.cover ? blobUrl(c.pds, ev.did, r.cover) : null, href: viewer(ev) }; },
  "social.popfeed.feed.review": (r, ev) => ({ app: "Popfeed", tone: "sec", verb: "reviewed", title: str(r.title, 120) + (Number.isFinite(r.rating) ? `  ·  ${r.rating}/10` : ""), text: str(r.text, 160), cover: first(r.posterUrl) || null, href: viewer(ev) }),
  "app.yoten.feed.session": (r, ev) => ({ app: "Yoten", tone: "pip", verb: "studied", title: [str(r.predefinedActivityName || r.activityName, 60), r.languageCode ? `(${r.languageCode})` : ""].filter(Boolean).join(" "), text: r.duration ? minutes(r.duration) : "", href: viewer(ev) }),

  "li.plonk.paste": (r, ev) => ({ app: "Plonk", tone: "pip", verb: "pasted", title: str(r.title, 100), text: r.lang ? str(r.lang, 30) : "", href: r.shortUrl ? `https://plonk.li/p/${r.shortUrl}` : viewer(ev) }),
  "stream.thought.blip": (r, ev) => ({ app: "Thought", tone: "sec", verb: "thought", text: str(r.content, 200), href: viewer(ev) }),
  "social.kibun.status": (r, ev) => ({ app: "kibun", tone: "ter", verb: "is feeling", swatch: str(r.emoji, 8), text: str(r.text, 160), href: viewer(ev) }),
  "im.flushing.right.now": (r, ev) => ({ app: "flushing.im", tone: "ter", verb: "is flushing", swatch: str(r.emoji, 8), text: str(r.text, 160), href: viewer(ev) }),
  "xyz.statusphere.status": (r, ev) => ({ app: "Statusphere", tone: "ter", verb: "set a status", swatch: str(r.status, 8), href: viewer(ev) }),
  "blue.moji.feed.reaction": (r, ev) => ({ app: "Bluemoji", tone: "ter", verb: `reacted ${str(r.emoji?.name, 40)}`.trim(), href: viewer(ev), lookup: typeof r.subject === "string" ? { kind: "post", subject: r.subject } : undefined }),
  "social.psky.feed.post": (r, ev) => ({ app: "Picosky", tone: "pip", verb: "said", text: str(r.text, 200), href: viewer(ev) }),
  "social.psky.chat.message": (r, ev) => ({ app: "Picosky", tone: "pip", verb: "said", text: str(r.content, 200), href: viewer(ev) }),
  "net.anisota.feed.post": (r, ev) => ({ app: "Anisota", tone: "pip", verb: "posted", text: str(r.text, 200), href: viewer(ev) }),
  "systems.witchcraft.kira.fortune": (r, ev) => ({ app: "Witchcraft Systems", tone: "sec", verb: "drew a fortune", text: str(r.text, 200), href: viewer(ev) }),

  "blue.place.pixel": (r, ev) => ({ app: "place", tone: "pip", verb: "placed a pixel", color: pixelColors[r.color] || null, text: str(r.note, 120), small: !r.note, href: viewer(ev) }),
  "at.skyplace.pixel": (r, ev) => ({ app: "skyplace", tone: "pip", verb: "placed a pixel", color: /^#[0-9a-f]{6}$/i.test(r.color || "") ? r.color : null, href: viewer(ev) }),
  "space.dailygame.score": (r, ev) => ({ app: "dailygame", tone: "pip", verb: r.completed ? "solved today's puzzle" : "played today's puzzle", title: str(r.game, 60), text: r.attempts ? `${r.attempts} tries` : "", href: viewer(ev) }),
  "farm.smol.games.skyrdle.score": (r, ev) => ({ app: "Skyrdle", tone: "pip", verb: r.isWin ? "solved a Skyrdle" : "played a Skyrdle", text: r.score ? `${r.score}/6` : "", small: true, href: viewer(ev) }),
  "blue.2048.game": (r, ev) => ({ app: "2048", tone: "pip", verb: "played 2048", text: Number.isFinite(r.currentScore) ? `score ${r.currentScore}` : "", small: true, href: viewer(ev) }),
  "place.wisp.fs": (r, ev) => ({ app: "wisp.place", tone: "pip", verb: "published a site", title: str(r.site, 80), href: viewer(ev) }),
  "tech.tokimeki.poll.vote": (r, ev) => ({ app: "Tokimeki", tone: "pip", verb: "voted in a poll", href: viewer(ev), lookup: r.poll?.uri ? { kind: "poll", subject: { uri: r.poll.uri, option: r.optionIndex } } : undefined }),
  "xyz.atpoke.graph.poke": (r, ev) => ({ app: "atpoke", tone: "ter", verb: "poked someone", href: viewer(ev), lookup: { kind: "profile", subject: r.subject } }),
};
KINDS["fm.teal.alpha.feed.play"] = KINDS["fm.teal.feed.play"];

export const KNOWN = new Set(Object.keys(KINDS));
export const isKnown = (collection) => KINDS.hasOwnProperty(collection);

/** ctx: { pds, frontend } */
// apps with a profile page of their own (checked by fetching each with a did, 2026-12-03): their cards link
// there instead of to the raw record. teal.fm always (the listen's own link is the scrobbler's, e.g. last.fm).
const APP_PROFILE = [
  ["fm.teal.", "https://teal.fm/profile/"],
  ["sh.tangled.", "https://tangled.org/"],
  ["org.tangled.", "https://tangled.org/"],
  ["buzz.bookhive.", "https://bookhive.buzz/profile/"],
  ["social.grain.", "https://grain.social/profile/"],
  ["at.margin.", "https://margin.at/profile/"],
];

export function describe(ev, ctx) {
  const fn = KINDS[ev.collection];
  if (!fn || !ev.record || typeof ev.record !== "object") return null;
  try {
    const card = fn(ev.record, ev, ctx);
    if (!card) return null;
    const app = APP_PROFILE.find(([prefix]) => ev.collection.startsWith(prefix));
    if (app && (card.href === viewer(ev) || ev.collection.startsWith("fm.teal."))) card.href = app[1] + ev.did;
    // a card with nothing to say beyond its verb is shown small
    if (!card.title && !card.text && !card.image && !card.cover && !card.quote && !card.lookup && !card.swatch && !card.color) card.small = true;
    return card;
  } catch (e) {
    return null;
  }
}

const GROUP_MS = 60 * 60e3;
/**
 * cards for a newest-first list of events. small ones (likes, reposts, follows, ...) that are next to each
 * other in the timeline, by the same account in the same collection, become one card with a count
 * ("liked 9 posts"); nothing is moved out of its place in time and nothing is left out.
 * returns [{ ev, card, count }]
 */
export function cardsFor(events, ctx, limit = Infinity) {
  const out = [];
  for (const ev of events) {
    const card = describe(ev, ctx);
    if (!card) continue;
    const last = out[out.length - 1];
    if (card.small && last && last.card.small && last.ev.did === ev.did && last.ev.collection === ev.collection && last.oldest - ev.time < GROUP_MS) {
      last.count++;
      last.oldest = ev.time;
      continue;
    }
    if (out.length >= limit) break;
    out.push({ ev, card, count: 1, oldest: ev.time });
  }
  return out;
}

const PLURAL = {
  "liked a post": (n) => `liked ${n} posts`,
  "reposted a post": (n) => `reposted ${n} posts`,
  "followed someone": (n) => `followed ${n} accounts`,
  "starred a repository": (n) => `starred ${n} repositories`,
  "placed a pixel": (n) => `placed ${n} pixels`,
  "voted in a poll": (n) => `voted in ${n} polls`,
  "poked someone": (n) => `poked ${n} times`,
};
/** the verb of a (possibly grouped) card */
export function verbOf(card, count) {
  return count > 1 && PLURAL[card.verb] ? PLURAL[card.verb](count) : count > 1 ? `${card.verb} ×${count}` : card.verb;
}

/** "now", "4m", "2h", "3d" */
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return Math.round(s / 60) + "m";
  if (s < 86400) return Math.round(s / 3600) + "h";
  return Math.round(s / 86400) + "d";
}
