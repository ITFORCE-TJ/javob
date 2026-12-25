'use client';

import { PASSWORD_MIN_LENGTH, type TeamMember, type UserRole } from '@javob/shared';
import { type FormEvent, useState } from 'react';
import { createMember } from '@/app/(app)/team/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { ROLE_LABELS } from '@/lib/team-format';

const EMPTY = { name: '', email: '', password: '' };

/** Adds a member with a temporary password; the plan's user limit is shown as a clear message. */
export function AddMemberForm({
  roles,
  usersLimit,
  onAdded,
}: {
  roles: UserRole[];
  usersLimit: { used: number; limit: number; planName: string } | null;
  onAdded: (member: TeamMember) => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [role, setRole] = useState<UserRole>('operator');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.password.length < PASSWORD_MIN_LENGTH) {
      return setError(`Пароль не короче ${PASSWORD_MIN_LENGTH} символов`);
    }
    setBusy(true);
    setError(null);
    setDone(null);
    const result = await createMember({
      name: form.name.trim(),
      email: form.email.trim(),
      role,
      password: form.password,
    });
    setBusy(false);
    if (!result.ok) {
      const code = result.error.code;
      if (code === 'PLAN_LIMIT') {
        return setError(
          usersLimit
            ? `На тарифе «${usersLimit.planName}» можно до ${usersLimit.limit} сотрудников. Удалите кого-то из команды или смените тариф.`
            : 'Достигнут лимит сотрудников по тарифу. Удалите кого-то из команды или смените тариф.',
        );
      }
      if (code === 'CONFLICT') return setError('Сотрудник с таким email уже есть');
      if (code === 'FORBIDDEN') return setError('Нет прав добавить сотрудника с этой ролью');
      if (code === 'VALIDATION_FAILED') return setError('Проверьте имя, email и пароль');
      return setError('Не удалось добавить сотрудника');
    }
    onAdded(result.data);
    setDone(`Сотрудник ${result.data.name} добавлен. Передайте email и временный пароль лично.`);
    setForm(EMPTY);
  }

  const atLimit = usersLimit !== null && usersLimit.used >= usersLimit.limit;

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => setOpen(true)}>
          Добавить сотрудника
        </Button>
        {atLimit && (
          <span className="text-[12.5px] text-op-ink">
            Лимит тарифа: {usersLimit.used} из {usersLimit.limit} сотрудников
          </span>
        )}
        {done && (
          <span role="status" className="text-[12.5px] text-ai-ink">
            {done}
          </span>
        )}
      </div>
    );
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="font-display text-base font-semibold">Новый сотрудник</h2>
        {atLimit && (
          <p className="rounded-control bg-op-soft px-3 py-2 text-[12.5px] text-op-ink">
            Достигнут лимит тарифа: {usersLimit.used} из {usersLimit.limit} сотрудников.
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Имя"
            required
            maxLength={120}
            autoComplete="off"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Field
            label="Email"
            type="email"
            required
            autoComplete="off"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="new-member-role" className="text-[13px] font-medium">
              Роль
            </label>
            <select
              id="new-member-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="h-10 rounded-control border border-line bg-panel px-3 text-[13.5px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="Временный пароль"
            type="text"
            required
            minLength={PASSWORD_MIN_LENGTH}
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            hint={`Не короче ${PASSWORD_MIN_LENGTH} символов`}
          />
        </div>
        {error && (
          <p role="alert" className="text-[12.5px] text-bad">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="text-[12.5px] text-ai-ink">
            {done}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Добавляем…' : 'Добавить'}
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Отмена
          </Button>
        </div>
      </form>
    </Card>
  );
}
