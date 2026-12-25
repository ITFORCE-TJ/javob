import { type Language } from '@javob/shared';

/** Lower case, ё -> е, everything but letters and digits -> one space. Works for ru and tg. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function words(text: string): string[] {
  const n = normalizeText(text);
  return n ? n.split(' ') : [];
}

/**
 * Crude stem so that "доставка", "доставку", "доставки" or "цена", "цены" compare equal. Good
 * enough for keyword triggers in two inflected languages without a morphology library.
 */
export function stem(word: string): string {
  if (word.length >= 5) return word.slice(0, -2);
  if (word.length === 4) return word.slice(0, -1);
  return word;
}

/** Does `text` contain the keyword phrase (every word of it, by stem, in any order)? */
export function containsPhrase(textStems: Set<string>, phrase: string): boolean {
  const parts = words(phrase);
  if (parts.length === 0) return false;
  return parts.every((w) => {
    const s = stem(w);
    for (const t of textStems) if (t === s || t.startsWith(s)) return true;
    return false;
  });
}

export function stemSet(text: string): Set<string> {
  return new Set(words(text).map(stem));
}

const TG_LETTERS = /[ғӣқӯҳҷ]/i;
const TG_WORDS = new Set([
  'салом',
  'рахмат',
  'ташаккур',
  'чанд',
  'нарх',
  'нархаш',
  'шумо',
  'мехохам',
  'мехостам',
  'хаст',
  'нест',
  'барои',
  'кай',
  'чи',
  'чист',
  'доред',
  'метавонам',
  'бисер',
  'хуб',
  'salom',
  'rahmat',
  'tashakkur',
  'chand',
  'narx',
  'narxash',
  'shumo',
  'mehoham',
  'mexoham',
  'hast',
  'nest',
  'baroi',
  'kay',
  'chist',
  'dored',
  'metavonam',
]);
const RU_WORDS = new Set([
  'здравствуйте',
  'привет',
  'сколько',
  'стоит',
  'цена',
  'можно',
  'есть',
  'как',
  'где',
  'когда',
  'хочу',
  'спасибо',
  'пожалуйста',
  'доставка',
  'у',
  'вас',
  'мне',
  'это',
]);

/**
 * Russian or Tajik? Tajik-only letters decide at once; otherwise common words in Cyrillic and Latin
 * script are counted. Mixed or unknown text keeps the fallback (contact or company language).
 */
export function detectLanguage(text: string, fallback: Language): Language {
  if (TG_LETTERS.test(text)) return 'tg';
  let tg = 0;
  let ru = 0;
  for (const w of words(text)) {
    if (TG_WORDS.has(w)) tg += 1;
    if (RU_WORDS.has(w)) ru += 1;
  }
  if (tg > ru) return 'tg';
  if (ru > tg) return 'ru';
  return fallback;
}

/** Numbers as written in a text ("1 200", "1200", "12,5" -> "1200", "12.5"), for the price guard. */
export function extractNumbers(text: string): string[] {
  const found = text.match(/\d[\d\s\u00a0.,]*\d|\d/g) ?? [];
  return found
    .map((raw) =>
      raw
        .replace(/[\s\u00a0]/g, '')
        .replace(/,(\d{1,2})$/, '.$1')
        .replace(/[.,](?=\d{3}\b)/g, '')
        .replace(/[.,]$/, ''),
    )
    .filter(Boolean);
}

/**
 * Numbers in the reply that appear nowhere in the allowed sources (knowledge chunks, templates,
 * the customer's own words). One of them in a reply is treated as an invented price or term.
 */
export function inventedNumbers(reply: string, allowedSources: string[]): string[] {
  const allowed = new Set(allowedSources.flatMap(extractNumbers));
  return extractNumbers(reply).filter((n) => !allowed.has(n));
}

/** Rough token count (Voyage/Claude count more precisely; this only sizes chunks). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}
