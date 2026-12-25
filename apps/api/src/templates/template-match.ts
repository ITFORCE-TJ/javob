import { type Language } from '@javob/shared';
import { containsPhrase, stemSet } from '../ai/text';

export interface MatchableTemplate {
  id: string;
  title: string;
  triggerKeywords: string[];
  bodyRu: string | null;
  bodyTg: string | null;
  priority: number;
  isActive: boolean;
}

export interface TemplateMatch<T extends MatchableTemplate = MatchableTemplate> {
  template: T;
  body: string;
  keyword: string;
}

/**
 * The template whose trigger keywords appear in the customer's text. Higher priority wins, then
 * the longer (more specific) keyword. A template without a body for the customer's language
 * falls back to the other language rather than to the LLM, because prices live only in templates.
 */
export function matchTemplate<T extends MatchableTemplate>(
  templates: T[],
  text: string,
  language: Language,
): TemplateMatch<T> | null {
  const stems = stemSet(text);
  let best: (TemplateMatch<T> & { score: number }) | null = null;
  for (const template of templates) {
    if (!template.isActive) continue;
    const body =
      (language === 'tg' ? template.bodyTg : template.bodyRu) ??
      (language === 'tg' ? template.bodyRu : template.bodyTg);
    if (!body?.trim()) continue;
    for (const keyword of template.triggerKeywords) {
      if (!keyword.trim() || !containsPhrase(stems, keyword)) continue;
      const score = template.priority * 1000 + keyword.length;
      if (!best || score > best.score) best = { template, body, keyword, score };
    }
  }
  return best ? { template: best.template, body: best.body, keyword: best.keyword } : null;
}

/** First handoff phrase found in the text (default list plus the company's own). */
export function matchHandoffKeyword(text: string, keywords: readonly string[]): string | null {
  const stems = stemSet(text);
  for (const keyword of keywords) {
    if (keyword.trim() && containsPhrase(stems, keyword)) return keyword;
  }
  return null;
}
