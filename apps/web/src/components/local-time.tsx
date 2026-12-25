'use client';

import { useEffect, useState } from 'react';
import { timeLabel } from '@/lib/inbox-format';

/**
 * A time in the viewer's own time zone. Rendered after mount only: the server does not know the
 * browser's zone, and rendering it there would differ from the browser (hydration mismatch).
 */
export function LocalTime({
  iso,
  format = 'label',
  className,
}: {
  iso: string | null;
  format?: 'label' | 'datetime' | 'date';
  className?: string;
}) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!iso) return setText('');
    const date = new Date(iso);
    if (format === 'datetime') {
      setText(
        date.toLocaleString('ru-RU', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
    } else if (format === 'date') {
      setText(date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }));
    } else {
      setText(timeLabel(iso));
    }
  }, [iso, format]);
  return (
    <time dateTime={iso ?? undefined} className={className}>
      {text}
    </time>
  );
}
