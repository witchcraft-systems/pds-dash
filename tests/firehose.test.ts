import { decode } from "../src/lib/cbor.ts";
import { parseFrame } from "../src/lib/firehose.ts";
import { assertEquals } from "./helpers.ts";

// a minimal DAG-CBOR writer, for building frames
function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 256) return [(major << 5) | 24, n];
  if (n < 65536) return [(major << 5) | 25, n >> 8, n & 255];
  if (n < 2 ** 32) return [(major << 5) | 26, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const big = BigInt(n);
  return [(major << 5) | 27, ...Array.from({ length: 8 }, (_, i) => Number((big >> BigInt(56 - 8 * i)) & 255n))];
}
type Cbor = number | string | boolean | null | Uint8Array | Cbor[] | { [key: string]: Cbor } | { $link: Uint8Array };
function encode(value: Cbor): number[] {
  if (value === null) return [0xf6];
  if (value === true) return [0xf5];
  if (value === false) return [0xf4];
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    return [...head(3, bytes.length), ...bytes];
  }
  if (value instanceof Uint8Array) return [...head(2, value.length), ...value];
  if (Array.isArray(value)) return [...head(4, value.length), ...value.flatMap(encode)];
  if ("$link" in value) return [...head(6, 42), ...encode(value.$link as Uint8Array)];
  const entries = Object.entries(value);
  return [...head(5, entries.length), ...entries.flatMap(([key, item]) => [...encode(key), ...encode(item as Cbor)])];
}
const frame = (header: Cbor, body: Cbor) => new Uint8Array([...encode(header), ...encode(body)]);
const cid = new Uint8Array([0, 1, 0x71, 0x12, 0x20, ...new Array(32).fill(7)]);

Deno.test("cbor: values of every kind, and where each one ends", () => {
  const value = { a: 1, b: -5, big: 1_704_101, huge: 2 ** 40, s: "häh", bytes: new Uint8Array(300).fill(9), list: [true, false, null], link: { $link: cid } };
  const bytes = new Uint8Array([...encode(value), 0x01]);
  const decoded = decode(bytes);
  assertEquals(decoded.end, bytes.length - 1);
  const out = decoded.value as Record<string, unknown>;
  assertEquals([out.a, out.b, out.big, out.huge, out.s, out.list], [1, -5, 1_704_101, 2 ** 40, "häh", [true, false, null]]);
  assertEquals((out.bytes as Uint8Array).length, 300);
  assertEquals(((out.link as { cid: Uint8Array }).cid).length, cid.length);
  assertEquals(decode(bytes, decoded.end).value, 1);
});

Deno.test("cbor: a cut-off value is an error, not garbage", () => {
  const bytes = new Uint8Array(encode({ text: "hello world" })).subarray(0, 9);
  let threw = false;
  try {
    decode(bytes);
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

Deno.test("a commit frame: who wrote, and what kind of record", () => {
  const event = parseFrame(frame({ op: 1, t: "#commit" }, {
    seq: 1704200,
    repo: "did:plc:abc",
    rev: "3miz47hqapg2a",
    commit: { $link: cid },
    blocks: new Uint8Array(5000).fill(1),
    ops: [
      { action: "create", path: "app.bsky.feed.post/3miz47hqapg2a", cid: { $link: cid } },
      { action: "update", path: "app.bsky.actor.profile/self", cid: { $link: cid } },
      { action: "delete", path: "app.bsky.feed.like/3miz47hqapg2b", cid: null },
    ],
    time: "2026-12-01T12:00:00.000Z",
  }));
  assertEquals(event, {
    kind: "commit",
    seq: 1704200,
    did: "did:plc:abc",
    ops: [
      { action: "create", collection: "app.bsky.feed.post", rkey: "3miz47hqapg2a" },
      { action: "update", collection: "app.bsky.actor.profile", rkey: "self" },
      { action: "delete", collection: "app.bsky.feed.like", rkey: "3miz47hqapg2b" },
    ],
  });
});

Deno.test("identity, account, error and unknown frames", () => {
  assertEquals(parseFrame(frame({ op: 1, t: "#identity" }, { seq: 7, did: "did:plc:abc", handle: "a.example" })), { kind: "identity", seq: 7, did: "did:plc:abc" });
  assertEquals(parseFrame(frame({ op: 1, t: "#account" }, { seq: 8, did: "did:plc:abc", active: false, status: "deactivated" })), { kind: "account", seq: 8, did: "did:plc:abc", active: false });
  assertEquals(parseFrame(frame({ op: 1, t: "#account" }, { seq: 9, did: "did:plc:abc", active: true })), { kind: "account", seq: 9, did: "did:plc:abc", active: true });
  assertEquals(parseFrame(frame({ op: -1 }, { error: "FutureCursor", message: "x" })), { kind: "error", error: "FutureCursor" });
  assertEquals(parseFrame(frame({ op: 1, t: "#sync" }, { seq: 10, did: "did:plc:abc" })), null);
  assertEquals(parseFrame(frame({ op: 1, t: "#info" }, { name: "OutdatedCursor" })), null);
});
