import { describe, expect, it } from 'vitest';
import { renderTemplate, templateBody, templateParamCount } from './wa-templates';

describe('WhatsApp template helpers', () => {
  const components = [
    { type: 'HEADER', format: 'TEXT', text: 'Заказ' },
    { type: 'BODY', text: 'Ваш заказ {{1}} готов. Забрать можно до {{2}}.' },
  ];

  it('finds the body, counts parameters and renders them', () => {
    const body = templateBody(components);
    expect(body).toBe('Ваш заказ {{1}} готов. Забрать можно до {{2}}.');
    expect(templateParamCount(body)).toBe(2);
    expect(renderTemplate(body, ['1234', '18:00'])).toBe(
      'Ваш заказ 1234 готов. Забрать можно до 18:00.',
    );
    expect(templateParamCount('Без параметров')).toBe(0);
    expect(templateBody(null)).toBe('');
  });
});
