'use client';

import { MAX_TAG_LENGTH, MAX_TAGS } from '@javob/shared';
import { type KeyboardEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { addTag, removeTag } from '@/lib/tags';

/**
 * Tag chips with remove buttons and an add input. `onChange` saves the whole list and returns an
 * error message, or null when saved. Suggestions come through a shared <datalist>.
 */
export function TagsEditor({
  label,
  tags,
  suggestionsId,
  disabled,
  onChange,
  onFocus,
}: {
  label: string;
  tags: string[];
  suggestionsId?: string;
  disabled?: boolean;
  onChange: (tags: string[]) => Promise<string | null>;
  /** E.g. load suggestions the first time the input is used. */
  onFocus?: () => void;
}) {
  const inputId = useId();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string[]) {
    setBusy(true);
    setError(null);
    const failure = await onChange(next);
    setBusy(false);
    if (failure) setError(failure);
    return !failure;
  }

  async function add() {
    const result = addTag(tags, value);
    if (result.error) return setError(result.error);
    if (result.tags.length === tags.length) return setValue('');
    if (await save(result.tags)) setValue('');
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if ((event.key === 'Enter' || event.key === ',') && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void add();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={inputId}
        className="text-[12px] font-semibold uppercase tracking-[0.05em] text-muted"
      >
        {label}
      </label>
      {tags.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-hover pl-2.5 pr-1 text-[12px] font-medium"
            >
              {tag}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Удалить тег ${tag}`}
                  disabled={busy}
                  onClick={() => void save(removeTag(tags, tag))}
                  className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-line hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25"
                >
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <div className="flex gap-1.5">
          <input
            id={inputId}
            value={value}
            maxLength={MAX_TAG_LENGTH}
            list={suggestionsId}
            disabled={busy || tags.length >= MAX_TAGS}
            onFocus={onFocus}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={tags.length >= MAX_TAGS ? `Не больше ${MAX_TAGS}` : 'Новый тег'}
            className="h-[38px] min-w-0 flex-1 rounded-control border border-line bg-panel px-3 text-[13px] text-text outline-none placeholder:text-muted focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
          />
          <Button variant="default" disabled={busy || !value.trim()} onClick={() => void add()}>
            Добавить
          </Button>
        </div>
      )}
      {disabled && tags.length === 0 && <p className="text-[12.5px] text-muted">Нет тегов</p>}
      {error && (
        <p role="alert" className="text-[12px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
