'use client';

import { type ConversationNoteItem } from '@javob/shared';
import { useState } from 'react';
import { LocalTime } from '@/components/local-time';

/** Internal note in the timeline: dashed amber frame, never sent to the customer. */
export function NoteItem({
  note,
  canDelete,
  onDelete,
}: {
  note: ConversationNoteItem;
  canDelete: boolean;
  onDelete: (noteId: string) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <li className="flex justify-center">
      <div className="flex w-full max-w-[88%] flex-col gap-1 rounded-[12px] border border-dashed border-op bg-op-soft/50 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <span className="font-semibold text-op-ink">
            Заметка · {note.authorName ?? 'сотрудник'}
            <span className="font-normal text-muted">
              {' · '}
              <LocalTime iso={note.createdAt} />
            </span>
          </span>
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const failure = await onDelete(note.id);
                setBusy(false);
                if (failure) setError(failure);
              }}
              className="cursor-pointer rounded-[6px] px-1.5 py-0.5 font-medium text-muted hover:bg-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25 disabled:opacity-50"
            >
              Удалить
            </button>
          )}
        </div>
        <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">{note.text}</p>
        {error && (
          <p role="alert" className="text-[12px] text-bad">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
