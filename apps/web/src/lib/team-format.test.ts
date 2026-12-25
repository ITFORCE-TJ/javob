import { describe, expect, it } from 'vitest';
import {
  AI_LIMIT_TEXT,
  assignableRoles,
  canManageMember,
  canToggleAvailability,
  formatDuration,
  formatShare,
  formatUsd,
  planWarningText,
  usageLevel,
  usageShare,
} from './team-format';

const usage = {
  plan: 'start' as const,
  planName: 'Старт',
  limits: { users: 3, channels: 2, aiRepliesPerMonth: 1000 },
  period: '2026-12',
  usage: { users: 3, channels: 1, aiReplies: 100, conversations: 10, aiCostUsd: 1.5 },
  aiLimitReached: false,
  warnings: [] as Array<'users' | 'channels' | 'aiReplies'>,
};

describe('team-format', () => {
  it('formatDuration', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(-1)).toBe('—');
    expect(formatDuration(0)).toBe('0 с');
    expect(formatDuration(44.6)).toBe('45 с');
    expect(formatDuration(60)).toBe('1 мин');
    expect(formatDuration(80)).toBe('1 мин 20 с');
    expect(formatDuration(3600)).toBe('1 ч');
    expect(formatDuration(7500)).toBe('2 ч 5 мин');
  });

  it('formatShare and formatUsd', () => {
    expect(formatShare(null)).toBe('—');
    expect(formatShare(0.644)).toBe('64%');
    expect(formatShare(1)).toBe('100%');
    expect(formatUsd(12.345).replace(/\s/g, ' ')).toBe('12,35 $');
    expect(formatUsd(0).replace(/\s/g, ' ')).toBe('0,00 $');
  });

  it('usage share and level', () => {
    expect(usageShare(5, 0)).toBe(0);
    expect(usageShare(15, 10)).toBe(1);
    expect(usageShare(2, 4)).toBe(0.5);
    expect(usageLevel(7, 10)).toBe('ok');
    expect(usageLevel(8, 10)).toBe('warn');
    expect(usageLevel(10, 10)).toBe('full');
  });

  it('planWarningText', () => {
    expect(planWarningText(usage)).toBeNull();
    expect(planWarningText({ ...usage, warnings: ['users', 'aiReplies'] })).toContain(
      'сотрудники, AI-ответы',
    );
    expect(planWarningText({ ...usage, aiLimitReached: true })).toBe(AI_LIMIT_TEXT);
  });

  it('roles the caller may assign and manage', () => {
    expect(assignableRoles('owner')).toEqual(['owner', 'admin', 'operator']);
    expect(assignableRoles('admin')).toEqual(['operator']);
    expect(assignableRoles('operator')).toEqual([]);
    const owner = { id: 'o', role: 'owner' as const };
    const admin = { id: 'a', role: 'admin' as const };
    const op = { id: 'p', role: 'operator' as const };
    expect(canManageMember(owner, admin)).toBe(true);
    expect(canManageMember(owner, owner)).toBe(false);
    expect(canManageMember(admin, op)).toBe(true);
    expect(canManageMember(admin, { id: 'a2', role: 'admin' })).toBe(false);
    expect(canManageMember(op, { id: 'p2', role: 'operator' })).toBe(false);
    expect(canToggleAvailability(op, op)).toBe(true);
    expect(canToggleAvailability(op, admin)).toBe(false);
    expect(canToggleAvailability(admin, op)).toBe(true);
  });
});
