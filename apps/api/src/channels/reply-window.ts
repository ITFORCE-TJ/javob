import { type ChannelMode, type ChannelType } from '@javob/shared';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Messenger / Instagram: an operator (HUMAN_AGENT tag) may answer up to 7 days after the customer. */
export const HUMAN_AGENT_WINDOW_MS = 7 * DAY_MS;

export interface ReplyWindow {
  /** A free-form message (text, files) can be sent now by this sender. */
  canReply: boolean;
  /** When that stops being possible (null = no window, or already closed with no last message). */
  closesAt: Date | null;
  /** The reply must carry the HUMAN_AGENT tag (Messenger / Instagram, 24 hours to 7 days). */
  humanAgent: boolean;
  /** Only an approved template can be sent (WhatsApp after 24 hours). */
  needsTemplate: boolean;
}

/**
 * Whether a free-form reply can be sent now.
 * - Telegram bots can always answer a chat the customer started.
 * - Telegram Business (can_reply right) and WhatsApp: 24 hours after the customer's last message;
 *   after that WhatsApp accepts only approved templates.
 * - Messenger and Instagram: 24 hours for everyone; an operator may still answer up to 7 days with
 *   the HUMAN_AGENT tag, the AI may not.
 */
export function replyWindow(
  channel: { type: ChannelType; mode: ChannelMode },
  lastCustomerMsgAt: Date | null,
  now: Date = new Date(),
  sender: 'operator' | 'ai' = 'operator',
): ReplyWindow {
  if (channel.type === 'telegram' && channel.mode === 'bot')
    return { canReply: true, closesAt: null, humanAgent: false, needsTemplate: false };
  const needsTemplateWhenClosed = channel.type === 'whatsapp';
  if (!lastCustomerMsgAt)
    return {
      canReply: false,
      closesAt: null,
      humanAgent: false,
      needsTemplate: needsTemplateWhenClosed,
    };

  const standardCloses = new Date(lastCustomerMsgAt.getTime() + DAY_MS);
  if (now < standardCloses)
    return { canReply: true, closesAt: standardCloses, humanAgent: false, needsTemplate: false };

  const tagged = channel.type === 'messenger' || channel.type === 'instagram';
  if (tagged && sender === 'operator') {
    const agentCloses = new Date(lastCustomerMsgAt.getTime() + HUMAN_AGENT_WINDOW_MS);
    if (now < agentCloses)
      return { canReply: true, closesAt: agentCloses, humanAgent: true, needsTemplate: false };
    return { canReply: false, closesAt: agentCloses, humanAgent: false, needsTemplate: false };
  }
  return {
    canReply: false,
    closesAt: standardCloses,
    humanAgent: false,
    needsTemplate: needsTemplateWhenClosed,
  };
}
