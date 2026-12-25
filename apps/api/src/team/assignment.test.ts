import { describe, expect, it } from 'vitest';
import { pickAssignee } from './assignment';

const d = (iso: string) => new Date(iso);

describe('pickAssignee', () => {
  it('picks the operator with the fewest open conversations', () => {
    expect(
      pickAssignee(
        [
          { id: 'a', openAssigned: 3, lastAssignedAt: null },
          { id: 'b', openAssigned: 1, lastAssignedAt: d('2026-12-25T10:00:00Z') },
        ],
        10,
      ),
    ).toBe('b');
  });

  it('on a tie gives it to whoever waited longest, never-assigned first', () => {
    const list = [
      { id: 'a', openAssigned: 1, lastAssignedAt: d('2026-12-25T10:00:00Z') },
      { id: 'b', openAssigned: 1, lastAssignedAt: d('2026-12-25T09:00:00Z') },
    ];
    expect(pickAssignee(list, 10)).toBe('b');
    expect(pickAssignee([...list, { id: 'c', openAssigned: 1, lastAssignedAt: null }], 10)).toBe(
      'c',
    );
  });

  it('skips operators at the cap and returns null when all are full', () => {
    const list = [
      { id: 'a', openAssigned: 2, lastAssignedAt: null },
      { id: 'b', openAssigned: 1, lastAssignedAt: null },
    ];
    expect(pickAssignee(list, 2)).toBe('b');
    expect(pickAssignee(list, 1)).toBeNull();
    expect(pickAssignee([], 5)).toBeNull();
  });
});
