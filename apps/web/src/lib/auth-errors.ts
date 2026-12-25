import { type ErrorCode } from '@javob/shared';
import { type ApiError } from './api';

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  INVALID_CREDENTIALS: 'Неверный email или пароль',
  COMPANY_REQUIRED: 'Этот email есть в нескольких компаниях. Выберите компанию',
  TENANT_SUSPENDED: 'Аккаунт компании приостановлен. Напишите в поддержку',
  RATE_LIMITED: 'Слишком много попыток. Попробуйте через несколько минут',
  CONFLICT: 'Такие данные уже заняты',
  VALIDATION_FAILED: 'Проверьте поля формы',
  UNAUTHORIZED: 'Сессия закончилась, войдите снова',
};

const FIELD_HINTS: Record<string, string> = {
  email: 'Введите корректный email',
  password: 'Пароль: от 8 до 128 символов',
  name: 'Введите имя',
  companyName: 'Название компании: от 2 символов',
  slug: 'Адрес: латиница, цифры и дефис, 3–40 символов',
};

/** Russian text for an API error, for forms. */
export function authErrorMessage(error: Pick<ApiError, 'code' | 'details'>): string {
  if (error.code === 'CONFLICT' && error.details?.field === 'slug') {
    return 'Этот адрес компании уже занят';
  }
  return MESSAGES[error.code] ?? 'Что-то пошло не так. Попробуйте ещё раз';
}

/** Per-field Russian hints from a VALIDATION_FAILED error. */
export function fieldErrors(error: Pick<ApiError, 'code' | 'details'>): Record<string, string> {
  if (error.code !== 'VALIDATION_FAILED') return {};
  const fields = (error.details?.fields ?? {}) as Record<string, string>;
  return Object.fromEntries(
    Object.keys(fields).map((name) => [name, FIELD_HINTS[name] ?? 'Проверьте это поле']),
  );
}

/** Only same-site relative paths are allowed after login (no open redirects). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/inbox';
  }
  return next;
}
