/**
 * Who runs the service, for the public privacy and data deletion pages (the Meta app needs both
 * URLs). Read on the server at request time, so one image works for any company:
 * LEGAL_ENTITY_NAME and LEGAL_CONTACT_EMAIL in the web container's environment.
 */
export interface LegalInfo {
  entity: string;
  email: string | null;
  updated: string;
}

/** Date the texts were last changed; update it together with the texts. */
export const LEGAL_UPDATED = '2026-12-25';

export function legalInfo(env: Record<string, string | undefined> = process.env): LegalInfo {
  const entity = env.LEGAL_ENTITY_NAME?.trim() || 'владелец сервиса Javob';
  const email = env.LEGAL_CONTACT_EMAIL?.trim() || null;
  return { entity, email, updated: LEGAL_UPDATED };
}

export function formatLegalDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
