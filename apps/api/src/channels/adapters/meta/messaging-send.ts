import { type OutboundMessage } from '@javob/shared';
import { ChannelSendError } from '../../channel-adapter';
import { type MetaGraphApi, type MetaHost } from './graph-api';
import { mapMetaSendError } from './meta-errors';
import { splitTextLimited } from './text-split';

/**
 * Send API of Messenger (graph.facebook.com/<PAGE_ID>/messages, page token) and Instagram
 * (graph.instagram.com/<IG_ID>/messages, Instagram user token): same body shape. Long text is
 * split; files go by URL. Inside the 24-hour window messaging_type is RESPONSE; an operator reply
 * after it (up to 7 days) goes with the HUMAN_AGENT tag.
 */
export async function sendMessaging(
  api: MetaGraphApi,
  host: MetaHost,
  accountId: string,
  token: string,
  out: OutboundMessage,
  limit: { maxBytes?: number; maxChars?: number },
): Promise<{ externalMessageId: string }> {
  const tag = out.humanAgent
    ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' }
    : { messaging_type: 'RESPONSE' };
  const recipient = { id: out.externalChatId };
  const bodies: Record<string, unknown>[] = [];
  const text = out.text?.trim();
  if (text) {
    for (const part of splitTextLimited(text, limit)) {
      bodies.push({ recipient, ...tag, message: { text: part } });
    }
  }
  for (const file of out.attachments ?? []) {
    bodies.push({
      recipient,
      ...tag,
      message: {
        attachment: { type: file.type === 'image' ? 'image' : 'file', payload: { url: file.url } },
      },
    });
  }
  if (bodies.length === 0) throw new ChannelSendError('REJECTED', 'Nothing to send');

  let firstId: string | undefined;
  for (const body of bodies) {
    try {
      const res = await api.request<{ message_id?: string }>(host, `${accountId}/messages`, {
        method: 'POST',
        token,
        body,
      });
      if (!res.message_id) throw new Error('Send API returned no message_id');
      firstId ??= res.message_id;
    } catch (error) {
      throw mapMetaSendError(error);
    }
  }
  return { externalMessageId: firstId! };
}

export function credentialToken(
  credentials: Record<string, unknown> | null,
  key = 'accessToken',
): string {
  const token = credentials?.[key];
  if (typeof token !== 'string' || !token) {
    throw new ChannelSendError('TOKEN_INVALID', 'Channel has no access token');
  }
  return token;
}
