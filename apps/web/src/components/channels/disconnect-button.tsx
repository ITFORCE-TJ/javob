'use client';

import { useState } from 'react';
import { disconnectChannel } from '@/app/(app)/channels/actions';
import { Button } from '@/components/ui/button';

export function DisconnectButton({ id, name }: { id: string; name: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="danger"
        disabled={pending}
        onClick={async () => {
          if (
            !window.confirm(
              `Отключить ${name}? Новые сообщения перестанут приходить, диалоги останутся.`,
            )
          )
            return;
          setPending(true);
          const result = await disconnectChannel(id);
          setPending(false);
          if (!result.ok) setError('Не удалось отключить');
        }}
      >
        {pending ? 'Отключаем…' : 'Отключить'}
      </Button>
      {error && <span className="text-xs text-bad">{error}</span>}
    </span>
  );
}
