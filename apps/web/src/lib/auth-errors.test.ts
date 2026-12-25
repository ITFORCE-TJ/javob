import { describe, expect, it } from 'vitest';
import { authErrorMessage, fieldErrors, safeNextPath } from './auth-errors';

describe('auth error helpers', () => {
  it('maps codes to Russian messages', () => {
    expect(authErrorMessage({ code: 'INVALID_CREDENTIALS' })).toBe('Неверный email или пароль');
    expect(authErrorMessage({ code: 'CONFLICT', details: { field: 'slug' } })).toMatch(/адрес/);
    expect(authErrorMessage({ code: 'INTERNAL' })).toMatch(/Попробуйте/);
  });

  it('turns validation details into field hints', () => {
    expect(
      fieldErrors({ code: 'VALIDATION_FAILED', details: { fields: { email: 'Invalid email' } } }),
    ).toEqual({ email: 'Введите корректный email' });
    expect(fieldErrors({ code: 'CONFLICT' })).toEqual({});
  });

  it('allows only local redirect targets', () => {
    expect(safeNextPath('/channels')).toBe('/channels');
    expect(safeNextPath('//evil.example')).toBe('/inbox');
    expect(safeNextPath('https://evil.example')).toBe('/inbox');
    expect(safeNextPath(null)).toBe('/inbox');
  });
});
