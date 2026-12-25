import { type ChannelStatus } from '@javob/shared';
import { Pill } from '@/components/ui/pill';

export function ChannelStatusPill({ status }: { status: ChannelStatus }) {
  if (status === 'active')
    return (
      <Pill tone="ai" dot>
        Активен
      </Pill>
    );
  if (status === 'error')
    return (
      <Pill tone="bad" dot>
        Ошибка
      </Pill>
    );
  return <Pill>Отключён</Pill>;
}
