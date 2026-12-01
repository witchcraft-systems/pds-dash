// TIDs: the timestamp identifiers atproto uses for record keys and repository revisions.
const ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";

/** The time a TID encodes, in milliseconds since the epoch; null if the string is not a TID. */
export function tidToMs(tid: string): number | null {
  if (tid.length !== 13) return null;
  let value = 0n;
  for (const char of tid) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = (value << 5n) | BigInt(digit);
  }
  // 53 bits of microseconds, then 10 bits of clock id
  return Number((value >> 10n) / 1000n);
}
