'use client';

import { type ContactDetail, type Language } from '@javob/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { type ContactPatch } from '@/app/(app)/inbox/actions';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { cn } from '@/lib/cn';

const LANGUAGE_OPTIONS: { value: '' | Language; label: string }[] = [
  { value: '', label: 'Авто' },
  { value: 'ru', label: 'Русский' },
  { value: 'tg', label: 'Тоҷикӣ' },
];

const SECTION_TITLE = 'text-[12px] font-semibold uppercase tracking-[0.05em] text-muted';

/** Name, phone, reply language and the staff's notes about the customer. */
export function CustomerFields({
  contact,
  onSave,
}: {
  contact: ContactDetail;
  onSave: (patch: ContactPatch) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(contact.name ?? '');
  const [phone, setPhone] = useState(contact.phone ?? '');
  const [notes, setNotes] = useState(contact.notes ?? '');
  const [busy, setBusy] = useState<'main' | 'lang' | 'notes' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notesSaved, setNotesSaved] = useState(false);

  useEffect(() => {
    setEditing(false);
    setName(contact.name ?? '');
    setPhone(contact.phone ?? '');
    setNotes(contact.notes ?? '');
    setError(null);
    setNotesSaved(false);
  }, [contact.id, contact.name, contact.phone, contact.notes]);

  async function run(kind: 'main' | 'lang' | 'notes', patch: ContactPatch): Promise<boolean> {
    setBusy(kind);
    setError(null);
    const failure = await onSave(patch);
    setBusy(null);
    if (failure) setError(failure);
    return !failure;
  }

  async function saveMain(event: FormEvent) {
    event.preventDefault();
    const ok = await run('main', { name: name.trim() || null, phone: phone.trim() || null });
    if (ok) setEditing(false);
  }

  const notesDirty = notes !== (contact.notes ?? '');

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <form onSubmit={saveMain} className="flex flex-col gap-3">
          <Field
            label="Имя"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            label="Телефон"
            type="tel"
            inputMode="tel"
            value={phone}
            maxLength={32}
            onChange={(e) => setPhone(e.target.value)}
            hint="В международном формате, например +992 90 123 45 67"
          />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={busy === 'main'}>
              {busy === 'main' ? 'Сохраняем…' : 'Сохранить'}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy === 'main'}>
              Отмена
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <dl className="flex min-w-0 flex-col gap-1.5 text-[13px]">
            <div className="flex gap-2">
              <dt className="w-[70px] shrink-0 text-muted">Имя</dt>
              <dd className="min-w-0 break-words">{contact.name ?? '—'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[70px] shrink-0 text-muted">Телефон</dt>
              <dd className="min-w-0 break-words">{contact.phone ?? '—'}</dd>
            </div>
          </dl>
          <Button
            variant="ghost"
            onClick={() => setEditing(true)}
            aria-label="Изменить имя и телефон"
          >
            Изменить
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="contact-language" className={SECTION_TITLE}>
          Язык ответов
        </label>
        <select
          id="contact-language"
          value={contact.language ?? ''}
          disabled={busy === 'lang'}
          onChange={(e) =>
            void run('lang', { language: (e.target.value || null) as Language | null })
          }
          className="h-[38px] rounded-control border border-line bg-panel px-2 text-[13px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
        >
          {LANGUAGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="contact-notes" className={SECTION_TITLE}>
          Заметки о клиенте
        </label>
        <textarea
          id="contact-notes"
          rows={3}
          value={notes}
          maxLength={4000}
          onChange={(e) => {
            setNotes(e.target.value);
            setNotesSaved(false);
          }}
          placeholder="Например: предпочитает звонки после 18:00"
          className="min-h-[72px] resize-y rounded-control border border-line bg-panel px-3 py-2 text-[13px] leading-relaxed text-text outline-none placeholder:text-muted focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
        />
        <div className="flex items-center gap-2">
          <Button
            variant="default"
            disabled={!notesDirty || busy === 'notes'}
            onClick={async () => {
              if (await run('notes', { notes: notes.trim() || null })) setNotesSaved(true);
            }}
          >
            {busy === 'notes' ? 'Сохраняем…' : 'Сохранить заметки'}
          </Button>
          {notesSaved && !notesDirty && (
            <span role="status" className="text-[12px] text-ai-ink">
              Сохранено
            </span>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className={cn('text-[12px] text-bad')}>
          {error}
        </p>
      )}
    </div>
  );
}
