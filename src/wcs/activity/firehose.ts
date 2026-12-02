// @ts-nocheck
// shared with witchcraft-systems-js (activity/firehose.js); keep the two in step
// firehose.js: the PDS's own event stream (com.atproto.sync.subscribeRepos), read in the browser.
// DAG-CBOR frames, the record itself taken from the frame's CAR blocks (no second request per record).
// no dependencies; works in browsers and in node 22+ (global WebSocket).

const utf8 = new TextDecoder();

/** DAG-CBOR: definite lengths only; CID links (tag 42) come back as { $link: "bafy…" } */
export function decodeCbor(bytes, start = 0) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = start;
  const need = (n) => { if (o + n > bytes.length) throw new Error("cbor: truncated"); };
  const arg = (info) => {
    if (info < 24) return info;
    if (info === 24) { need(1); return view.getUint8(o++); }
    if (info === 25) { need(2); o += 2; return view.getUint16(o - 2); }
    if (info === 26) { need(4); o += 4; return view.getUint32(o - 4); }
    if (info === 27) { need(8); o += 8; return Number(view.getBigUint64(o - 8)); }
    throw new Error("cbor: indefinite length");
  };
  const read = () => {
    need(1);
    const ib = view.getUint8(o++), major = ib >> 5, info = ib & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22 || info === 23) return null;
      if (info === 25) { need(2); o += 2; return half(view.getUint16(o - 2)); }
      if (info === 26) { need(4); o += 4; return view.getFloat32(o - 4); }
      if (info === 27) { need(8); o += 8; return view.getFloat64(o - 8); }
      throw new Error("cbor: simple " + info);
    }
    const n = arg(info);
    switch (major) {
      case 0: return n;
      case 1: return -1 - n;
      case 2: need(n); o += n; return bytes.subarray(o - n, o);
      case 3: need(n); o += n; return utf8.decode(bytes.subarray(o - n, o));
      case 4: { const a = []; for (let i = 0; i < n; i++) a.push(read()); return a; }
      case 5: { const m = {}; for (let i = 0; i < n; i++) { const k = read(); m[String(k)] = read(); } return m; }
      default: { const t = read(); return n === 42 && t instanceof Uint8Array ? { $link: cidString(t.subarray(1)) } : t; }
    }
  };
  const value = read();
  return { value, end: o };
}
function half(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
/** binary CID (v1) -> its base32 text form ("bafy…") */
export function cidString(bytes) {
  let out = "b", bits = 0, value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function varint(bytes, o) {
  let v = 0, shift = 0, b;
  do { b = bytes[o++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
  return [v, o];
}
/** the CAR slice of a commit: cid text -> block bytes */
export function readCar(bytes) {
  const blocks = new Map();
  let [hlen, o] = varint(bytes, 0);
  o += hlen;
  while (o < bytes.length) {
    let len; [len, o] = varint(bytes, o);
    const end = o + len, cidStart = o;
    // CIDv1: version, codec, then the multihash (code, length, digest)
    let x = o, v, code, mlen;
    [v, x] = varint(bytes, x); [code, x] = varint(bytes, x); [code, x] = varint(bytes, x); [mlen, x] = varint(bytes, x);
    const cidEnd = x + mlen;
    blocks.set(cidString(bytes.subarray(cidStart, cidEnd)), bytes.subarray(cidEnd, end));
    o = end;
  }
  return blocks;
}

/** one stream message -> { kind, seq, … } (commits carry their created/updated records) */
export function parseFrame(data) {
  const head = decodeCbor(data);
  const h = head.value || {};
  const body = decodeCbor(data, head.end).value || {};
  if (h.op === -1) return { kind: "error", error: String(body.error || ""), message: String(body.message || "") };
  const seq = Number(body.seq);
  if (h.t === "#commit") {
    let blocks = null;
    const ops = (body.ops || []).map((op) => {
      const [collection = "", rkey = ""] = String(op.path || "").split("/");
      let record = null;
      if (op.cid && op.action !== "delete") {
        try {
          blocks = blocks || (body.blocks instanceof Uint8Array ? readCar(body.blocks) : new Map());
          const b = blocks.get(op.cid.$link);
          if (b) record = decodeCbor(b).value;
        } catch (e) { record = null; }
      }
      return { action: String(op.action), collection, rkey, cid: op.cid ? op.cid.$link : null, record };
    });
    return { kind: "commit", seq, did: String(body.repo), time: String(body.time || ""), ops };
  }
  if (h.t === "#identity") return { kind: "identity", seq, did: String(body.did), handle: body.handle || null };
  if (h.t === "#account") return { kind: "account", seq, did: String(body.did), active: body.active !== false };
  return { kind: "other", seq };
}

const subscribeUrl = (pds, cursor) => {
  const u = new URL(pds.replace(/^http/, "ws") + "/xrpc/com.atproto.sync.subscribeRepos");
  if (cursor !== undefined && cursor !== null) u.searchParams.set("cursor", String(cursor));
  return u.toString();
};

/** "past" (events come), "future" (FutureCursor), or "head" (nothing comes: the cursor is the newest event) */
function probe(pds, cursor, quietMs = 700) {
  return new Promise((resolve) => {
    const ws = new WebSocket(subscribeUrl(pds, cursor));
    ws.binaryType = "arraybuffer";
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(t); try { ws.close(); } catch (e) { /* closed */ } resolve(r); };
    const t = setTimeout(() => finish("head"), quietMs + 2500);
    ws.onopen = () => { clearTimeout(t); setTimeout(() => finish("head"), quietMs); };
    ws.onmessage = (m) => {
      try {
        const f = parseFrame(new Uint8Array(m.data));
        finish(f.kind === "error" && f.error === "FutureCursor" ? "future" : f.kind === "error" ? "error" : "past");
      } catch (e) { finish("past"); }
    };
    ws.onerror = () => finish("error");
  });
}

/**
 * the newest sequence number: a binary search on FutureCursor (the stream has no "latest seq" call).
 * hint: a number seen before (localStorage), so a returning visitor needs only a few probes.
 */
export async function findHead(pds, hint) {
  let lo = 0, hi = 2 ** 32;
  if (hint > 0) {
    const r = await probe(pds, hint);
    if (r === "head") return hint;
    if (r === "past") { lo = hint; let step = 1024; for (;;) { const c = lo + step; const q = await probe(pds, c); if (q === "future") { hi = c; break; } if (q === "head") return c; lo = c; step *= 4; } }
    else if (r === "future") hi = hint;
    else throw new Error("stream unavailable");
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const r = await probe(pds, mid);
    if (r === "future") hi = mid; else if (r === "past") lo = mid; else if (r === "head") return mid; else throw new Error("stream unavailable");
  }
  return lo;
}

/**
 * replays the stream from `from`, then stays on it live. onEvent gets every frame (oldest first);
 * onCaughtUp fires once the replay reaches `head`. reconnects after drops, from the last frame seen.
 */
export function follow(pds, from, head, { onEvent, onCaughtUp }) {
  let ws = null, stopped = false, cursor = from, caught = false, delay = 1000, timer;
  const connect = () => {
    if (stopped) return;
    const cur = new WebSocket(subscribeUrl(pds, cursor));
    ws = cur;
    cur.binaryType = "arraybuffer";
    const catchTimer = setTimeout(() => { if (!caught) { caught = true; onCaughtUp && onCaughtUp(); } }, 6000);
    cur.onmessage = (m) => {
      let f;
      try { f = parseFrame(new Uint8Array(m.data)); } catch (e) { return; }
      if (f.kind === "error") { cursor = undefined; cur.close(); return; }
      if (Number.isFinite(f.seq)) cursor = f.seq;
      delay = 1000;
      onEvent(f);
      if (!caught && f.seq >= head) { caught = true; clearTimeout(catchTimer); onCaughtUp && onCaughtUp(); }
    };
    cur.onerror = () => cur.close();
    cur.onclose = () => {
      clearTimeout(catchTimer);
      if (stopped || ws !== cur) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    };
  };
  connect();
  return () => { stopped = true; clearTimeout(timer); ws && ws.close(); };
}
