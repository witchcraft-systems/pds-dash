// @ts-nocheck
// shared with witchcraft-systems-js (activity/events.js); keep the two in step
// events.js: what the accounts of a PDS have been doing, from the PDS alone.
//   loadRecent(pds): the last hours, from repo diffs (com.atproto.sync.getRepo with `since`) of the most
//     recently active accounts (listRepos' revs are TIDs, so they say when each account last wrote).
//   followLive(pds, onEvent): from now on, from the PDS's event stream (one websocket).
//   getAuthor(pds, did): handle, display name and avatar, cached.
// an event: { did, collection, rkey, cid, record, time (ms) }
import { decodeCbor, readCar, follow } from "./firehose";

const S32 = "234567abcdefghijklmnopqrstuvwxyz";
const utf8 = new TextDecoder();

/** a TID's time in ms (null when it is not a TID) */
export function tidTime(tid) {
  if (typeof tid !== "string" || !/^[234567a-z]{13}$/.test(tid)) return null;
  let v = 0n;
  for (const ch of tid) v = v * 32n + BigInt(S32.indexOf(ch));
  return Number(v >> 10n) / 1000;
}
export function tidAt(ms) {
  let v = BigInt(Math.floor(ms * 1000)) << 10n;
  let s = "";
  for (let i = 0; i < 13; i++) { s = S32[Number(v & 31n)] + s; v >>= 5n; }
  return s;
}

const TIME_FIELDS = ["createdAt", "playedTime", "sentAt", "completedAt", "playedAt", "time", "CreatedAt"];
/** when it happened: the record's own time if it has one that reads, else its key's */
export function eventTime(record, rkey) {
  for (const f of TIME_FIELDS) {
    const t = record && typeof record[f] === "string" ? Date.parse(record[f]) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return tidTime(rkey) ?? 0;
}

const xrpc = (pds, method, params) => {
  const u = new URL(pds + "/xrpc/" + method);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  return u;
};
async function getJson(pds, method, params) {
  const r = await fetch(xrpc(pds, method, params), { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(method + " " + r.status);
  return r.json();
}

export function blobUrl(pds, did, blob) {
  const cid = blob && (blob.ref?.$link || blob.cid || (typeof blob.ref === "string" ? blob.ref : null));
  return cid ? xrpc(pds, "com.atproto.sync.getBlob", { did, cid }).toString() : null;
}

/** records of a repo diff (a CAR): record cid -> path from the MST nodes in it, then the record blocks */
export function recordsOfDiff(carBytes) {
  const blocks = readCar(carBytes);
  const pathOf = new Map();
  for (const bytes of blocks.values()) {
    let node;
    try { node = decodeCbor(bytes).value; } catch (e) { continue; }
    if (!node || typeof node !== "object" || !Array.isArray(node.e) || !("l" in node)) continue;
    let last = "";
    for (const e of node.e) {
      if (!e || !(e.k instanceof Uint8Array) || !e.v?.$link) break;
      last = last.slice(0, e.p || 0) + utf8.decode(e.k);
      pathOf.set(e.v.$link, last);
    }
  }
  const out = [];
  for (const [cid, path] of pathOf) {
    const bytes = blocks.get(cid);
    if (!bytes) continue;
    let record;
    try { record = decodeCbor(bytes).value; } catch (e) { continue; }
    const slash = path.indexOf("/");
    out.push({ collection: path.slice(0, slash), rkey: path.slice(slash + 1), cid, record });
  }
  return out;
}

async function pool(items, limit, fn) {
  const out = [];
  let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

/**
 * the last `hours` of the `accounts` most recently active accounts, newest first.
 * keep(collection) picks what is worth fetching at all (records of other collections are dropped).
 */
export async function loadRecent(pds, { hours = 24, accounts = 16, keep = () => true, onProgress } = {}) {
  const since = Date.now() - hours * 3600e3;
  const repos = [];
  let cursor;
  do {
    const page = await getJson(pds, "com.atproto.sync.listRepos", cursor ? { limit: 1000, cursor } : { limit: 1000 });
    for (const r of page.repos || []) if (r.active !== false && (tidTime(r.rev) || 0) >= since) repos.push(r);
    cursor = page.repos?.length ? page.cursor : undefined;
  } while (cursor);
  repos.sort((a, b) => (tidTime(b.rev) || 0) - (tidTime(a.rev) || 0));
  const sinceRev = tidAt(since);
  const now = Date.now() + 5 * 60e3;
  const events = [];
  // each account's diff is added as it arrives (onProgress sees the list grow), newest first
  await pool(repos.slice(0, accounts), 6, async (r) => {
    const res = await fetch(xrpc(pds, "com.atproto.sync.getRepo", { did: r.did, since: sinceRev }));
    if (!res.ok) return;
    for (const x of recordsOfDiff(new Uint8Array(await res.arrayBuffer()))) {
      if (!keep(x.collection)) continue;
      const time = eventTime(x.record, x.rkey);
      if (time >= since && time <= now) events.push({ ...x, did: r.did, time });
    }
    events.sort((a, b) => b.time - a.time);
    onProgress && onProgress(events);
  });
  return events;
}

/** new records from now on (creates only), oldest first as they come. returns a stop function */
export function followLive(pds, onEvent, keep = () => true) {
  return follow(pds, undefined, Infinity, {
    onEvent(f) {
      if (f.kind !== "commit") return;
      for (const op of f.ops) {
        if (op.action !== "create" || !op.record || !keep(op.collection)) continue;
        onEvent({ did: f.did, collection: op.collection, rkey: op.rkey, cid: op.cid, record: op.record, time: eventTime(op.record, op.rkey) });
      }
    },
  });
}

const authors = new Map();
/** { handle, name, avatar } of an account of the PDS */
export function getAuthor(pds, did) {
  if (!authors.has(did)) {
    authors.set(did, (async () => {
      const [repo, profile] = await Promise.all([
        getJson(pds, "com.atproto.repo.describeRepo", { repo: did }).catch(() => null),
        getJson(pds, "com.atproto.repo.getRecord", { repo: did, collection: "app.bsky.actor.profile", rkey: "self" }).catch(() => null),
      ]);
      const v = profile?.value || {};
      const handle = repo?.handleIsCorrect === false ? "" : repo?.handle || "";
      return { did, handle, name: (v.displayName || "").trim(), avatar: v.avatar ? blobUrl(pds, did, v.avatar) : null };
    })());
  }
  return authors.get(did);
}
