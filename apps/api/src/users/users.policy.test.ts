import { describe, expect, it } from 'vitest';
import { assignableRoles, canManage } from './users.policy';

describe('users policy', () => {
  it('owner manages everyone and assigns every role', () => {
    expect(canManage('owner', 'owner')).toBe(true);
    expect(assignableRoles('owner')).toEqual(['owner', 'admin', 'operator']);
  });

  it('admin manages and creates only operators', () => {
    expect(canManage('admin', 'operator')).toBe(true);
    expect(canManage('admin', 'admin')).toBe(false);
    expect(canManage('admin', 'owner')).toBe(false);
    expect(assignableRoles('admin')).toEqual(['operator']);
  });

  it('operator manages nobody', () => {
    expect(canManage('operator', 'operator')).toBe(false);
    expect(assignableRoles('operator')).toEqual([]);
  });
});
