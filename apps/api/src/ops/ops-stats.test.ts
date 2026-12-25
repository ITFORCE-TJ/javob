import { describe, expect, it } from 'vitest';
import { evaluateAlerts, type OpsStats, renderMetrics } from './ops-stats';

const empty = { waiting: 0, active: 0, delayed: 0, failed: 0 };
const stats = (over: Partial<OpsStats> = {}): OpsStats => ({
  queues: {
    ingest: { ...empty },
    'ai-reply': { ...empty },
    outbound: { ...empty },
    'kb-index': { ...empty },
    maintenance: { ...empty },
  },
  window: { sent: 0, failed: 0, pendingOver5Min: 0 },
  webhookEventsPending: 0,
  channels: { active: 1, error: 0 },
  ...over,
});
const t = { queueWaiting: 100, sendFailureShare: 0.05 };

describe('evaluateAlerts', () => {
  it('is quiet when everything is normal', () => {
    expect(evaluateAlerts(stats(), t)).toEqual([]);
  });

  it('alerts on a queue above the threshold', () => {
    const s = stats();
    s.queues.ingest.waiting = 101;
    expect(evaluateAlerts(s, t).map((a) => a.key)).toEqual(['queue:ingest']);
    s.queues.ingest.waiting = 100;
    expect(evaluateAlerts(s, t)).toEqual([]);
  });

  it('alerts on more than 5% failed sends, but only with enough sends', () => {
    expect(
      evaluateAlerts(stats({ window: { sent: 90, failed: 10, pendingOver5Min: 0 } }), t)[0]?.key,
    ).toBe('send-failures');
    expect(
      evaluateAlerts(stats({ window: { sent: 95, failed: 5, pendingOver5Min: 0 } }), t),
    ).toEqual([]);
    expect(
      evaluateAlerts(stats({ window: { sent: 5, failed: 5, pendingOver5Min: 0 } }), t),
    ).toEqual([]);
  });

  it('alerts on stuck sends and channels in error', () => {
    const keys = evaluateAlerts(
      stats({
        window: { sent: 0, failed: 0, pendingOver5Min: 2 },
        channels: { active: 1, error: 1 },
      }),
      t,
    ).map((a) => a.key);
    expect(keys).toEqual(['send-stuck', 'channels-error']);
  });
});

describe('renderMetrics', () => {
  it('renders Prometheus gauges', () => {
    const s = stats();
    s.queues.outbound.waiting = 3;
    const text = renderMetrics(s);
    expect(text).toContain('# TYPE javob_queue_jobs gauge');
    expect(text).toContain('javob_queue_jobs{queue="outbound",state="waiting"} 3');
    expect(text).toContain('javob_channels{status="active"} 1');
    expect(text.endsWith('\n')).toBe(true);
  });
});
