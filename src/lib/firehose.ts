// The PDS's own event stream (com.atproto.sync.subscribeRepos), followed live: what changed, in which
// repository. The page then asks the PDS for the changed record itself, so nothing is decoded from the
// stream beyond "who" and "what kind".
import { decode } from "./cbor";

export type RepoEvent =
  | { kind: "commit"; seq: number; did: string; ops: { action: string; collection: string; rkey: string }[] }
  | { kind: "identity"; seq: number; did: string }
  | { kind: "account"; seq: number; did: string; active: boolean };

type Frame = RepoEvent | { kind: "error"; error: string } | null;

/** One websocket message of the stream: a header and a body, both DAG-CBOR. Null for event types the page has no use for. */
export function parseFrame(data: Uint8Array): Frame {
  const header = decode(data);
  const head = header.value as { op?: number; t?: string };
  const body = decode(data, header.end).value as Record<string, unknown>;
  if (head.op === -1) return { kind: "error", error: String(body.error ?? "") };
  const seq = Number(body.seq);
  if (!Number.isFinite(seq)) return null;
  switch (head.t) {
    case "#commit": {
      const ops = Array.isArray(body.ops) ? body.ops as { action?: unknown; path?: unknown }[] : [];
      return {
        kind: "commit",
        seq,
        did: String(body.repo),
        ops: ops.map((op) => {
          const [collection = "", rkey = ""] = String(op.path ?? "").split("/");
          return { action: String(op.action ?? ""), collection, rkey };
        }),
      };
    }
    case "#identity":
      return { kind: "identity", seq, did: String(body.did) };
    case "#account":
      return { kind: "account", seq, did: String(body.did), active: body.active !== false };
    default:
      return null;
  }
}

/**
 * Follows the stream from now on. After a dropped connection it continues from the last event it saw, so
 * nothing in between is missed. Returns a function that stops it.
 */
export function followRepoEvents(pdsUrl: string, onEvent: (event: RepoEvent) => void): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let cursor: number | undefined;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = () => {
    if (stopped) return;
    const url = new URL(pdsUrl.replace(/^http/, "ws") + "/xrpc/com.atproto.sync.subscribeRepos");
    if (cursor !== undefined) url.searchParams.set("cursor", String(cursor));
    const current = new WebSocket(url);
    socket = current;
    current.binaryType = "arraybuffer";
    current.onmessage = (message) => {
      let frame: Frame;
      try {
        frame = parseFrame(new Uint8Array(message.data as ArrayBuffer));
      } catch (error) {
        console.warn("repo events: unreadable frame", error);
        return;
      }
      if (!frame) return;
      if (frame.kind === "error") {
        // the server refuses the position (too old, or ahead of it): start again from now
        console.warn("repo events:", frame.error);
        cursor = undefined;
        current.close();
        return;
      }
      cursor = frame.seq;
      delay = 1000;
      onEvent(frame);
    };
    current.onerror = () => current.close();
    current.onclose = () => {
      if (stopped || socket !== current) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
  };

  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
