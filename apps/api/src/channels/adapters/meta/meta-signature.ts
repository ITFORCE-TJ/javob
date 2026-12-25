import { createHmac, timingSafeEqual } from 'node:crypto';
import { type WebhookRequest } from '../../channel-adapter';

export const META_SIGNATURE_HEADER = 'x-hub-signature-256';

/**
 * Meta webhooks: `X-Hub-Signature-256: sha256=<hex>` is HMAC-SHA256 of the raw request body with
 * the app secret. Checked on the bytes exactly as received (a re-serialized JSON body does not
 * match). Several secrets are accepted because Instagram Login apps sign with the Instagram app
 * secret, Messenger and WhatsApp with the Meta app secret.
 */
export function verifyMetaSignature(
  req: WebhookRequest,
  secrets: readonly (string | undefined)[],
): boolean {
  const header = req.headers[META_SIGNATURE_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !req.rawBody || !/^sha256=[0-9a-f]{64}$/i.test(value)) return false;
  const received = Buffer.from(value.slice(7).toLowerCase(), 'hex');
  let ok = false;
  for (const secret of secrets) {
    if (!secret) continue;
    const expected = createHmac('sha256', secret).update(req.rawBody).digest();
    // No early exit: every configured secret is checked in constant time.
    if (timingSafeEqual(expected, received)) ok = true;
  }
  return ok;
}

/** Test helper and documentation of the format. */
export function signMetaBody(body: string | Buffer, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}
