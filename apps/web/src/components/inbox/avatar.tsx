import { type ChannelType } from '@javob/shared';
import { cn } from '@/lib/cn';
import { CHANNEL_COLORS, CHANNEL_NAMES, initials } from '@/lib/inbox-format';

/** Initials avatar with the channel's color mark in the corner. */
export function ContactAvatar({
  name,
  channel,
  size = 'md',
}: {
  name: string;
  channel?: ChannelType;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full bg-hover font-display font-semibold text-text',
        size === 'sm' && 'size-7 text-[10.5px]',
        size === 'md' && 'size-10 text-[13px]',
        size === 'lg' && 'size-16 text-lg',
      )}
      aria-hidden="true"
    >
      {initials(name)}
      {channel && (
        <span
          title={CHANNEL_NAMES[channel]}
          className="absolute -bottom-0.5 -right-0.5 size-3.5 rounded-[5px] border-2 border-panel"
          style={{ background: CHANNEL_COLORS[channel] }}
        />
      )}
    </span>
  );
}
