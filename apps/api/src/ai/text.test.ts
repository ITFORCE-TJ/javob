import { describe, expect, it } from 'vitest';
import { containsPhrase, detectLanguage, extractNumbers, inventedNumbers, stemSet } from './text';

describe('detectLanguage', () => {
  it('sees Tajik letters and words in Cyrillic and Latin script', () => {
    expect(detectLanguage('Нархи диван чанд аст?', 'ru')).toBe('tg');
    expect(detectLanguage('Шумо доставка доред?', 'ru')).toBe('tg');
    expect(detectLanguage('salom, narxash chand?', 'ru')).toBe('tg');
    expect(detectLanguage('Ман мехоҳам фармоиш диҳам', 'ru')).toBe('tg');
  });

  it('keeps Russian and falls back on unknown text', () => {
    expect(detectLanguage('Здравствуйте, сколько стоит диван?', 'tg')).toBe('ru');
    expect(detectLanguage('ок', 'tg')).toBe('tg');
    expect(detectLanguage('ок', 'ru')).toBe('ru');
  });
});

describe('containsPhrase', () => {
  it('matches inflected words by stem, in any order', () => {
    const s = stemSet('Сколько стоит доставку до Худжанда?');
    expect(containsPhrase(s, 'доставка')).toBe(true);
    expect(containsPhrase(s, 'стоимость доставки')).toBe(false);
    expect(containsPhrase(stemSet('Какие цены на диваны?'), 'цена')).toBe(true);
    expect(containsPhrase(stemSet('Позовите оператора'), 'оператор')).toBe(true);
    expect(containsPhrase(stemSet('Какая гарантия?'), 'доставка')).toBe(false);
  });
});

describe('numbers and the price guard', () => {
  it('normalizes thousands separators and decimal commas', () => {
    expect(extractNumbers('Диван 3 200 сомони, скидка 10%, вес 12,5 кг, 1.500')).toEqual([
      '3200',
      '10',
      '12.5',
      '1500',
    ]);
  });

  it('flags numbers that are not in the sources', () => {
    const sources = ['Диван «Бахор» стоит 3200 сомони. Доставка 2-3 дня.'];
    expect(inventedNumbers('Диван стоит 3 200 сомони, доставка 2-3 дня', sources)).toEqual([]);
    expect(inventedNumbers('Диван стоит 2900 сомони', sources)).toEqual(['2900']);
  });
});
