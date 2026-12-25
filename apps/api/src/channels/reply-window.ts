import { type ChannelMode, type ChannelType } from '@javob/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a free-form reply can be sent now. Telegram bots can always answer a chat the customer
 * started; Telegram Business (can_reply right) and the Meta channels allow it only within 24 hours
 * of the customer's last message.
 */
export function replyWindow(
  channel: { type: ChannelType; mode: ChannelMode },
  lastCustomerMsgAt: Date | null,
  now: Date = new Date(),
): { canReply: boolean; closesAt: Date | null } {
  if (channel.type === 'telegram' && channel.mode === 'bot')
    return { canReply: true, closesAt: null };
  if (!lastCustomerMsgAt) return { canReply: false, closesAt: null };
  const closesAt = new Date(lastCustomerMsgAt.getTime() + DAY_MS);
  return { canReply: now < closesAt, closesAt };
}
