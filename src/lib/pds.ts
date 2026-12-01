// Everything the page asks the PDS, and nothing but the PDS: plain XRPC queries, no AppView, no CDN,
// no directory lookups. Blobs are linked as the PDS stores them (com.atproto.sync.getBlob).
import { Config } from "../../config";

const TIMEOUT_MS = 20_000;

export class XrpcError extends Error {
  constructor(readonly status: number, readonly code: string, nsid: string) {
    super(`${nsid}: ${status} ${code}`);
  }
  /** The request itself was refused (unknown or deactivated repository, missing record): asking again gives the same. */
  get permanent(): boolean {
    return this.status === 400 || this.status === 404;
  }
}

async function xrpc<T>(nsid: string, params: Record<string, string | number | undefined>): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${Config.PDS_URL}/xrpc/${nsid}?${query}`, { signal: abort.signal });
    if (!response.ok) {
      const code = await response.json().then((body) => String(body?.error ?? ""), () => "");
      throw new XrpcError(response.status, code, nsid);
    }
    return await response.json() as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface RepoRef {
  did: string;
  /** the repository's latest revision, a TID: the time of its last write of any kind */
  rev: string;
}

/** Every active repository on the PDS (deactivated and taken-down ones are left out). */
export async function listRepos(): Promise<RepoRef[]> {
  const repos: RepoRef[] = [];
  let cursor: string | undefined = undefined;
  do {
    const page: { repos: { did: string; rev: string; active?: boolean }[]; cursor?: string } = await xrpc(
      "com.atproto.sync.listRepos",
      { limit: 1000, cursor },
    );
    for (const repo of page.repos) {
      if (repo.active !== false) repos.push({ did: repo.did, rev: repo.rev });
    }
    cursor = page.cursor;
  } while (cursor);
  return repos;
}

export interface Profile {
  displayName: string;
  avatarCid: string | null;
}

/** The account's profile record; an account without one has no name and no avatar. */
export async function getProfile(did: string): Promise<Profile> {
  try {
    const record: { value?: { displayName?: string; avatar?: { ref?: { $link?: string } } } } = await xrpc(
      "com.atproto.repo.getRecord",
      { repo: did, collection: "app.bsky.actor.profile", rkey: "self" },
    );
    return {
      displayName: record.value?.displayName ?? "",
      avatarCid: record.value?.avatar?.ref?.$link ?? null,
    };
  } catch (error) {
    if (error instanceof XrpcError && error.permanent) return { displayName: "", avatarCid: null };
    throw error;
  }
}

/** The account's handle, as the PDS knows it. */
export async function getHandle(did: string): Promise<string> {
  const repo: { handle?: string } = await xrpc("com.atproto.repo.describeRepo", { repo: did });
  return repo.handle ?? "";
}

export interface PdsRecord {
  uri: string;
  cid: string;
  value: unknown;
}

/** One page of an account's posts, newest record key first. No cursor = that was the last page. */
export async function listPosts(
  did: string,
  cursor: string | undefined,
  limit: number,
): Promise<{ records: PdsRecord[]; cursor?: string }> {
  try {
    const page: { records: PdsRecord[]; cursor?: string } = await xrpc("com.atproto.repo.listRecords", {
      repo: did,
      collection: "app.bsky.feed.post",
      limit,
      cursor,
    });
    return { records: page.records, cursor: page.records.length < limit ? undefined : page.cursor };
  } catch (error) {
    // the repository went away since it was listed: it has no posts to show
    if (error instanceof XrpcError && error.permanent) return { records: [] };
    throw error;
  }
}

/** A single post; null if it does not exist (any more). */
export async function getPost(did: string, rkey: string): Promise<PdsRecord | null> {
  try {
    return await xrpc("com.atproto.repo.getRecord", { repo: did, collection: "app.bsky.feed.post", rkey });
  } catch (error) {
    if (error instanceof XrpcError && error.permanent) return null;
    throw error;
  }
}

/** The blob exactly as the PDS holds it. */
export function blobUrl(did: string, cid: string): string {
  return `${Config.PDS_URL}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
}

export function rkeyOf(uri: string): string {
  return uri.split("/")[4] ?? "";
}
