import { MAX_TAG_LENGTH, MAX_TAGS } from '@javob/shared';
import { z } from 'zod';

/** Trims, collapses spaces, drops empty and repeated tags (case-insensitive), keeps the first MAX_TAGS. */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
    const key = tag.toLocaleLowerCase('ru');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

export const tagsSchema = z
  .array(z.string().max(MAX_TAG_LENGTH * 2))
  .max(MAX_TAGS * 2)
  .transform(normalizeTags);
