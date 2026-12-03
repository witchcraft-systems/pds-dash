// lookup.ts: details a card only has a pointer to (a starred Tangled repository: its name and description),
// read from the record's own home after the card is drawn. cached per subject; a failed lookup leaves the card
// as it was. (the same as witchcraft-systems-js activity/lookup.js)
export type Details = { title?: string; text?: string; href?: string };
const cache = new Map<string, Promise<Details>>();

async function pdsOf(did: string): Promise<string> {
  const doc = did.startsWith("did:web:")
    ? await (await fetch(`https://${did.slice(8).replaceAll(":", "/")}/.well-known/did.json`)).json()
    : await (await fetch(`https://plc.directory/${did}`)).json();
  const svc = (doc.service || []).find((s: any) => String(s.id).endsWith("#atproto_pds"));
  if (!svc) throw new Error("no pds");
  return String(svc.serviceEndpoint).replace(/\/$/, "");
}

async function getRecord(did: string, collection: string, rkey: string): Promise<any> {
  const pds = await pdsOf(did);
  const q = new URLSearchParams({ repo: did, collection, rkey });
  const r = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${q}`);
  if (!r.ok) throw new Error(`getRecord ${r.status}`);
  return (await r.json()).value;
}

// a star's subject: { identity } (org.tangled.feed.star) or { did } (sh.tangled.feed.star): a repository with
// its own DID; or the older "at://owner/sh.tangled.repo/rkey"
async function tangledRepo(subject: any): Promise<Details> {
  const repoDid = subject && typeof subject === "object" ? subject.identity ?? subject.did : undefined;
  if (typeof repoDid === "string") {
    const m = await getRecord(repoDid, "org.tangled.repo.manifest", "self");
    return { title: m?.declaration?.name, text: m?.description, href: `https://tangled.org/${repoDid}` };
  }
  const p = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(String(subject || ""));
  if (!p) throw new Error("unknown subject");
  const repo = await getRecord(p[1], p[2], p[3]);
  return { title: repo?.name, text: repo?.description, href: repo?.name ? `https://tangled.org/${p[1]}/${repo.name}` : undefined };
}

const KINDS: Record<string, (subject: any) => Promise<Details>> = { "tangled-repo": tangledRepo };

/** lookup: { kind, subject } -> Promise<{ title?, text?, href? }> */
export function lookup({ kind, subject }: { kind: string; subject: any }): Promise<Details> {
  const key = kind + " " + JSON.stringify(subject);
  if (!cache.has(key)) cache.set(key, (KINDS[kind] ? KINDS[kind](subject) : Promise.reject(new Error("kind"))).catch(() => ({})));
  return cache.get(key)!;
}
