import { MAX_TAG_LENGTH, MAX_TAGS } from '@javob/shared';

/** Trims, collapses inner spaces and cuts a tag to the API's length limit. */
export function normalizeTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim();
}

export type AddTagResult = { tags: string[]; error: string | null };

/** Adds a tag unless it is empty, already there (any case) or the list is full. */
export function addTag(tags: readonly string[], raw: string): AddTagResult {
  const tag = normalizeTag(raw);
  if (!tag) return { tags: [...tags], error: null };
  if (tags.some((t) => t.toLocaleLowerCase('ru') === tag.toLocaleLowerCase('ru'))) {
    return { tags: [...tags], error: null };
  }
  if (tags.length >= MAX_TAGS) {
    return { tags: [...tags], error: `Не больше ${MAX_TAGS} тегов` };
  }
  return { tags: [...tags, tag], error: null };
}

export function removeTag(tags: readonly string[], tag: string): string[] {
  return tags.filter((t) => t !== tag);
}
