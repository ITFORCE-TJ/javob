import { describe, expect, it } from 'vitest';
import { matchHandoffKeyword, matchTemplate, type MatchableTemplate } from './template-match';

const t = (over: Partial<MatchableTemplate>): MatchableTemplate => ({
  id: over.title ?? 'id',
  title: 'T',
  triggerKeywords: [],
  bodyRu: 'ru',
  bodyTg: null,
  priority: 0,
  isActive: true,
  ...over,
});

describe('matchTemplate', () => {
  const templates = [
    t({
      title: 'delivery',
      triggerKeywords: ['доставка', 'расондан'],
      bodyRu: 'Доставка 50 сомони',
      bodyTg: 'Расондан 50 сомонӣ',
    }),
    t({
      title: 'delivery-khujand',
      triggerKeywords: ['доставка худжанд'],
      bodyRu: 'В Худжанд 120 сомони',
      priority: 5,
    }),
    t({ title: 'off', triggerKeywords: ['адрес'], isActive: false }),
  ];

  it('picks the matching template and the body for the language', () => {
    expect(matchTemplate(templates, 'Сколько стоит доставку?', 'ru')?.body).toBe(
      'Доставка 50 сомони',
    );
    expect(matchTemplate(templates, 'Расондан чанд пул?', 'tg')?.body).toBe('Расондан 50 сомонӣ');
  });

  it('prefers higher priority and skips inactive templates', () => {
    expect(matchTemplate(templates, 'доставка в Худжанд', 'ru')?.template.title).toBe(
      'delivery-khujand',
    );
    expect(matchTemplate(templates, 'какой у вас адрес', 'ru')).toBeNull();
  });

  it('falls back to the other language body', () => {
    expect(matchTemplate(templates, 'доставка худжанд', 'tg')?.body).toBe('В Худжанд 120 сомони');
  });
});

describe('matchHandoffKeyword', () => {
  it('finds a handoff phrase', () => {
    expect(matchHandoffKeyword('Хочу поговорить с живым человеком', ['живой человек'])).toBe(
      'живой человек',
    );
    expect(matchHandoffKeyword('нормально всё', ['оператор'])).toBeNull();
  });
});
