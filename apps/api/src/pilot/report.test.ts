import { type AnalyticsSummary } from '@javob/shared';
import { describe, expect, it } from 'vitest';
import { mvpCriteria, type PilotReport, renderPilotReport } from './report';

function summary(over: Partial<AnalyticsSummary['totals']> = {}, aiMedianSec: number | null = 12) {
  return {
    from: '2026-12-25T19:00:00.000Z',
    to: '2026-12-26T10:00:00.000Z',
    days: 1,
    timezone: 'Asia/Dushanbe',
    totals: {
      conversations: 10,
      messagesIn: 40,
      aiResolved: 6,
      aiResolvedBase: 10,
      aiResolvedShare: 0.6,
      handoffs: 3,
      aiReplies: 20,
      aiCostUsd: 0.5,
      ...over,
    },
    firstResponse: { medianSec: 15, p90Sec: 40, aiMedianSec, operatorMedianSec: 300 },
    daily: [],
    byChannel: [],
    handoffReasons: [{ reason: 'no_knowledge', count: 3 }],
    operators: [],
  } as unknown as AnalyticsSummary;
}

const okReliability = {
  webhooksUnprocessed: 0,
  webhooksWithError: 0,
  outboundFailed: 0,
  outboundStuck: 0,
};

describe('pilot report', () => {
  it('checks the MVP criteria', () => {
    const c = mvpCriteria(summary(), okReliability);
    expect(c.map((x) => x.ok)).toEqual([true, true, true]);
    const bad = mvpCriteria(summary({ aiResolvedShare: 0.3 }, 45), {
      ...okReliability,
      webhooksUnprocessed: 1,
      outboundStuck: 1,
    });
    expect(bad.map((x) => x.ok)).toEqual([false, false, false]);
    expect(bad[2]!.value).toBe('2');
  });

  it('says "no data" instead of failing on an empty period', () => {
    const c = mvpCriteria(
      summary({ aiResolvedShare: null, aiResolvedBase: 0 }, null),
      okReliability,
    );
    expect(c[0]!.ok).toBeNull();
    expect(c[0]!.value).toBe('нет данных');
  });

  it('renders the conversations to review', () => {
    const s = summary();
    const report: PilotReport = {
      tenant: { id: 't', name: 'Магазин', plan: 'pilot', timezone: 'Asia/Dushanbe' },
      from: new Date(s.from),
      to: new Date(s.to),
      summary: s,
      ai: { replies: 20, drafts: 2, handoffs: 3, failed: 0, costUsd: 0.5 },
      reliability: okReliability,
      review: [
        {
          conversationId: 'c1',
          channel: 'telegram',
          kind: 'handoff',
          reason: 'нет ответа в базе знаний',
          at: new Date('2026-12-26T06:00:00Z'),
          confidence: null,
          messages: [
            {
              at: new Date('2026-12-26T05:59:00Z'),
              who: 'contact',
              text: 'Есть рассрочка?',
              draft: false,
            },
          ],
        },
      ],
      criteria: mvpCriteria(s, okReliability),
    };
    const md = renderPilotReport(report);
    expect(md).toContain('# Пилот: Магазин');
    expect(md).toContain('| AI сам закрывает типовые вопросы | ≥ 50% | 60% (6 из 10) | да |');
    expect(md).toContain('### 1. Передан оператору · telegram · 26.12, 11:00');
    expect(md).toContain('> **Клиент**, 26.12, 10:59: Есть рассрочка?');
    expect(md).toContain('Причины передачи: нет ответа в базе знаний 3');
  });
});
