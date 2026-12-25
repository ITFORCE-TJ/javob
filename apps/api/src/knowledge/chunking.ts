import { estimateTokens } from '../ai/text';

/** Target chunk size (~500-800 tokens per the plan), in characters for Cyrillic text. */
export const CHUNK_MAX_CHARS = 2200;
const CHUNK_MIN_CHARS = 200;
/** Each chunk starts with the end of the previous one so an answer split across them is found. */
const OVERLAP_CHARS = 200;

export interface TextChunk {
  content: string;
  tokens: number;
}

/** Collapses whitespace inside lines and blank-line runs, keeps paragraph breaks. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitLong(paragraph: string, max: number): string[] {
  if (paragraph.length <= max) return [paragraph];
  const parts: string[] = [];
  const sentences = paragraph.split(/(?<=[.!?;:])\s+/);
  let current = '';
  for (const sentence of sentences) {
    if (sentence.length > max) {
      if (current) parts.push(current);
      current = '';
      for (let i = 0; i < sentence.length; i += max) parts.push(sentence.slice(i, i + max));
      continue;
    }
    if (current && current.length + sentence.length + 1 > max) {
      parts.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Splits a document into chunks of up to CHUNK_MAX_CHARS along paragraph and sentence borders,
 * with a small overlap. Pure function: same text, same chunks.
 */
export function chunkText(text: string, max = CHUNK_MAX_CHARS): TextChunk[] {
  const clean = cleanText(text);
  if (!clean) return [];
  const pieces = clean
    .split(/\n{2,}|\n(?=[-•*\d]+[.)]?\s)/)
    .flatMap((p) => splitLong(p.trim(), max - OVERLAP_CHARS))
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 2 > max) {
      chunks.push(current);
      const tail = current.slice(-OVERLAP_CHARS);
      const cut = tail.search(/\s/);
      current = `${cut >= 0 ? tail.slice(cut + 1) : tail}\n${piece}`;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) {
    // A tiny tail is merged into the previous chunk rather than stored alone.
    const last = chunks.at(-1);
    if (last && current.length < CHUNK_MIN_CHARS && last.length + current.length <= max * 1.2) {
      chunks[chunks.length - 1] = `${last}\n\n${current}`;
    } else {
      chunks.push(current);
    }
  }
  return chunks.map((content) => ({ content, tokens: estimateTokens(content) }));
}
