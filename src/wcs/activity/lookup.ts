// lookup.ts: the same as witchcraft-systems-js activity/lookup.js (kept in step by hand).
export type Details = { title?: string; text?: string; image?: string; imageAlt?: string; href?: string };
const cache = new Map<string, Promise<Details>>();
const pdsCache = new Map<string, Promise<{ pds: string; handle?: string }>>();
const cut = (s: any, n: number): string | undefined => { s = typeof s === "string" ? s.trim() : ""; return s.length > n ? s.slice(0, n - 1) + "…" : s || undefined; };

async function didDoc(did: string): Promise<any> {
  const url = did.startsWith("did:web:")
    ? `https://${did.slice(8).replaceAll(":", "/")}/.well-known/did.json`
    : `https://plc.directory/${did}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`did ${r.status}`);
  return r.json();
}

function pdsOf(did: string): Promise<{ pds: string; handle?: string }> {
  if (!pdsCache.has(did)) pdsCache.set(did, didDoc(did).then((doc) => {
    const svc = (doc.service || []).find((s: any) => String(s.id).endsWith("#atproto_pds"));
    if (!svc) throw new Error("no pds");
    const handle = (doc.alsoKnownAs || []).find((a: any) => String(a).startsWith("at://"));
    return { pds: String(svc.serviceEndpoint).replace(/\/$/, ""), handle: handle ? handle.slice(5) : undefined };
  }));
  return pdsCache.get(did)!;
}

function parseAt(uri: any): { did: string; collection: string; rkey: string } {
  const p = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(String(uri || ""));
  if (!p) throw new Error("not an at-uri");
  return { did: p[1], collection: p[2], rkey: p[3] };
}

async function getRecord(did: string, collection: string, rkey: string): Promise<any> {
  const { pds } = await pdsOf(did);
  const q = new URLSearchParams({ repo: did, collection, rkey });
  const r = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${q}`);
  if (!r.ok) throw new Error(`getRecord ${r.status}`);
  return (await r.json()).value;
}

const blobUrl = (pds: string, did: string, cid: string) => `${pds}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;

// a Bluesky post: its text and first picture
async function post(uri: any): Promise<Details> {
  const p = parseAt(uri);
  if (p.collection !== "app.bsky.feed.post") throw new Error("not a post");
  const [{ pds }, r] = await Promise.all([pdsOf(p.did), getRecord(p.did, p.collection, p.rkey)]);
  const imgs = r?.embed?.images || r?.embed?.media?.images || [];
  const cid = imgs[0]?.image?.ref?.$link;
  return { text: cut(r?.text, 300), image: cid ? blobUrl(pds, p.did, cid) : undefined, imageAlt: cut(imgs[0]?.alt, 200) };
}

// an account: its display name, else its handle
async function profile(did: any): Promise<Details> {
  if (typeof did !== "string" || !did.startsWith("did:")) throw new Error("not a did");
  const [{ handle }, r] = await Promise.all([pdsOf(did), getRecord(did, "app.bsky.actor.profile", "self").catch(() => null)]);
  return { title: cut(r?.displayName, 80) || (handle ? "@" + handle : undefined) };
}

// a calendar event: its name and description
async function calendarEvent(uri: any): Promise<Details> {
  const p = parseAt(uri);
  const r = await getRecord(p.did, p.collection, p.rkey);
  return { title: cut(r?.name, 120), text: cut(r?.description, 140) };
}

// a poll vote: the option chosen, and the post the poll is attached to
async function poll({ uri, option }: { uri: string; option: number }): Promise<Details> {
  const p = parseAt(uri);
  const r = await getRecord(p.did, p.collection, p.rkey);
  const chosen = Array.isArray(r?.options) ? r.options[option] : undefined;
  const about: Details = r?.subject?.uri ? await post(r.subject.uri).catch(() => ({})) : {};
  return { title: typeof chosen === "string" ? cut(`“${chosen}”`, 120) : undefined, text: about.text };
}

// a star's subject: { identity } (org.tangled.feed.star) or { did } (sh.tangled.feed.star): a repository with
// its own DID; or the older "at://owner/sh.tangled.repo/rkey"
async function tangledRepo(subject: any): Promise<Details> {
  const repoDid = subject && typeof subject === "object" ? subject.identity ?? subject.did : undefined;
  if (typeof repoDid === "string") {
    const m = await getRecord(repoDid, "org.tangled.repo.manifest", "self");
    return { title: cut(m?.declaration?.name, 120), text: cut(m?.description, 200), href: `https://tangled.org/${repoDid}` };
  }
  const p = parseAt(subject);
  const repo = await getRecord(p.did, p.collection, p.rkey);
  return { title: cut(repo?.name, 120), text: cut(repo?.description, 200), href: repo?.name ? `https://tangled.org/${p.did}/${repo.name}` : undefined };
}

const KINDS: Record<string, (subject: any) => Promise<Details>> = { post, profile, "calendar-event": calendarEvent, poll, "tangled-repo": tangledRepo };

/** lookup: { kind, subject } -> Promise<{ title?, text?, image?, imageAlt?, href? }> */
export function lookup({ kind, subject }: { kind: string; subject: any }): Promise<Details> {
  const key = kind + " " + JSON.stringify(subject);
  if (!cache.has(key)) cache.set(key, (KINDS[kind] ? KINDS[kind](subject) : Promise.reject(new Error("kind"))).catch(() => ({})));
  return cache.get(key)!;
}
