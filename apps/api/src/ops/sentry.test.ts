import { describe, expect, it } from 'vitest';
import { scrubEvent } from './sentry';

describe('scrubEvent', () => {
  it('drops bodies, cookies, auth headers, query strings, user and extras', () => {
    const event = scrubEvent({
      request: {
        data: { text: 'Мой номер +992900000000' },
        cookies: { access: 'x' },
        query_string: 'token=1',
        headers: { authorization: 'Bearer secret', 'user-agent': 'Mozilla' },
      },
      user: { email: 'a@b.tj' },
      extra: { body: 'x' },
      breadcrumbs: [{ category: 'http', data: { url: '/x?token=1' }, message: 'GET' }],
    });
    expect(event.request).toEqual({ headers: { 'user-agent': 'Mozilla' } });
    expect(event.user).toBeUndefined();
    expect(event.extra).toBeUndefined();
    expect(event.breadcrumbs).toEqual([{ category: 'http', message: 'GET' }]);
  });
});
