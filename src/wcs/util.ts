// small helpers of the wcs layout
const SWATCHES = ["pri", "sec", "pip", "ter"] as const;

/** one of the four accent swatches, always the same for the same did */
export function swatchFor(did: string): string {
  let h = 0;
  for (let i = 0; i < did.length; i++) h = (h * 31 + did.charCodeAt(i)) >>> 0;
  return SWATCHES[h % SWATCHES.length];
}

/** the letter shown in place of a missing avatar */
export function initialOf(name: string): string {
  const ch = [...(name || "").replace(/^@/, "").trim()][0];
  return ch ? ch.toUpperCase() : "·";
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
