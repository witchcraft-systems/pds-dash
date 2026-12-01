// A small DAG-CBOR reader: enough to read the frames of the repository event stream.
// Definite lengths only (DAG-CBOR has no others). CID links (tag 42) come back as { cid: bytes }.

export interface Decoded {
  value: unknown;
  /** offset of the first byte after the value */
  end: number;
}

const text = new TextDecoder();

export function decode(bytes: Uint8Array, start = 0): Decoded {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = start;

  const need = (count: number) => {
    if (offset + count > bytes.length) throw new Error("cbor: truncated");
  };

  const argument = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      need(1);
      return view.getUint8(offset++);
    }
    if (info === 25) {
      need(2);
      offset += 2;
      return view.getUint16(offset - 2);
    }
    if (info === 26) {
      need(4);
      offset += 4;
      return view.getUint32(offset - 4);
    }
    if (info === 27) {
      need(8);
      offset += 8;
      return Number(view.getBigUint64(offset - 8));
    }
    throw new Error("cbor: indefinite lengths are not DAG-CBOR");
  };

  const read = (): unknown => {
    need(1);
    const initial = view.getUint8(offset++);
    const major = initial >> 5;
    const info = initial & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22 || info === 23) return null;
      if (info === 26) {
        need(4);
        offset += 4;
        return view.getFloat32(offset - 4);
      }
      if (info === 27) {
        need(8);
        offset += 8;
        return view.getFloat64(offset - 8);
      }
      throw new Error(`cbor: unsupported simple value ${info}`);
    }
    const n = argument(info);
    switch (major) {
      case 0:
        return n;
      case 1:
        return -1 - n;
      case 2: {
        need(n);
        offset += n;
        return bytes.subarray(offset - n, offset);
      }
      case 3: {
        need(n);
        offset += n;
        return text.decode(bytes.subarray(offset - n, offset));
      }
      case 4: {
        const list: unknown[] = [];
        for (let i = 0; i < n; i++) list.push(read());
        return list;
      }
      case 5: {
        const map: Record<string, unknown> = {};
        for (let i = 0; i < n; i++) {
          const key = read();
          map[String(key)] = read();
        }
        return map;
      }
      default: { // 6: a tag
        const tagged = read();
        return n === 42 ? { cid: tagged } : tagged;
      }
    }
  };

  const value = read();
  return { value, end: offset };
}
