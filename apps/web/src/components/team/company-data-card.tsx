'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { deleteCompany } from '@/app/(app)/team/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/components/ui/field';

/** Contacts export (owners and admins) and company deletion (owner only). */
export function CompanyDataCard({ slug, isOwner }: { slug: string; isOwner: boolean }) {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const confirm = () =>
    start(async () => {
      const result = await deleteCompany(typed.trim());
      if (!result.ok) {
        setError(
          result.error.code === 'VALIDATION_FAILED'
            ? 'Адрес компании введён неверно'
            : result.error.message,
        );
        return;
      }
      router.replace('/login');
    });

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="font-display text-base font-semibold">Данные компании</h2>
        <p className="mt-1 text-[13px] text-muted">
          Выгрузка клиентов в CSV для Excel или Google Таблиц.
        </p>
      </div>
      <div>
        <a
          href="/api/contacts/export"
          className="inline-flex h-[38px] items-center rounded-control border border-line px-3.5 text-[13.5px] font-medium hover:bg-panel-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25"
        >
          Скачать клиентов (CSV)
        </a>
      </div>
      {isOwner && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <div>
            <h3 className="text-[13.5px] font-semibold text-bad">Удалить компанию</h3>
            <p className="mt-1 text-[13px] text-muted">
              Каналы отключатся, а сотрудники, клиенты, переписка и база знаний удалятся навсегда.
              Чтобы подтвердить, введите адрес компании: <b className="text-text">{slug}</b>
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-[220px] flex-1">
              <Field
                label="Адрес компании"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
              />
            </div>
            <Button
              variant="danger"
              disabled={typed.trim() !== slug}
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Удалить компанию
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={open}
        title="Удалить компанию навсегда?"
        confirmLabel="Удалить всё"
        danger
        busy={pending}
        error={error}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        Это нельзя отменить. Все данные компании будут удалены, а вы выйдете из Javob.
      </ConfirmDialog>
    </Card>
  );
}
