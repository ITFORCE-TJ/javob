/**
 * Splits text into parts of at most `maxBytes` UTF-8 bytes (Instagram: 1000 bytes, about 500
 * Cyrillic characters) or `maxChars` characters, cutting at a line break or a space when possible
 * and never inside a character.
 */
export function splitTextLimited(
  text: string,
  limit: { maxBytes?: number; maxChars?: number },
): string[] {
  const fits = (s: string) =>
    (limit.maxChars === undefined || [...s].length <= limit.maxChars) &&
    (limit.maxBytes === undefined || Buffer.byteLength(s, 'utf8') <= limit.maxBytes);
  const parts: string[] = [];
  let rest = text.trim();
  while (rest && !fits(rest)) {
    // Longest prefix (in whole code points) that fits.
    const chars = [...rest];
    let lo = 1;
    let hi = chars.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(chars.slice(0, mid).join(''))) lo = mid;
      else hi = mid - 1;
    }
    const prefix = chars.slice(0, lo).join('');
    let cut = prefix.lastIndexOf('\n');
    if (cut < prefix.length / 2) cut = prefix.lastIndexOf(' ');
    if (cut < prefix.length / 2) cut = prefix.length;
    parts.push(prefix.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}
