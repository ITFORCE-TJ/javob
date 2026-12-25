import { TENANT_SLUG_PATTERN } from '@javob/shared';

// Russian and Tajik Cyrillic -> Latin, close to the usual Tajik transliteration.
const MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ғ: 'gh',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  ӣ: 'i',
  й: 'y',
  к: 'k',
  қ: 'q',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ӯ: 'u',
  ф: 'f',
  х: 'kh',
  ҳ: 'h',
  ц: 'ts',
  ч: 'ch',
  ҷ: 'j',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

/** "Бахор Мебель" -> "bakhor-mebel". Empty or too short results get a fallback the caller fixes. */
export function slugify(name: string): string {
  const latin = [...name.toLowerCase()].map((ch) => MAP[ch] ?? ch).join('');
  const slug = latin
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return TENANT_SLUG_PATTERN.test(slug) ? slug : `company-${slug}`.replace(/-+$/, '').slice(0, 32);
}

/** Adds a short random suffix when the slug is taken. */
export function withSuffix(slug: string, random: string): string {
  return `${slug.slice(0, 33)}-${random}`;
}
