'use client';

import { type CompanyChoice } from '@javob/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { authErrorMessage, fieldErrors, safeNextPath } from '@/lib/auth-errors';
import { companyChoices, postAuth } from './auth-form';

export function LoginForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get('next'));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [companies, setCompanies] = useState<CompanyChoice[]>([]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    const failure = await postAuth('login', {
      email: form.get('email'),
      password: form.get('password'),
      company: form.get('company') || undefined,
    });
    if (!failure) {
      router.replace(next);
      router.refresh();
      return;
    }
    setPending(false);
    if (failure.code === 'COMPANY_REQUIRED') setCompanies(companyChoices(failure));
    setError(authErrorMessage(failure));
    setFields(fieldErrors(failure));
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        hint={fields.email}
        aria-invalid={Boolean(fields.email)}
      />
      <Field
        label="Пароль"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        hint={fields.password}
        aria-invalid={Boolean(fields.password)}
      />
      {companies.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="company" className="text-[13px] font-medium">
            Компания
          </label>
          <select
            id="company"
            name="company"
            required
            className="h-10 rounded-control border border-line bg-panel px-3 text-[13.5px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
          >
            {companies.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-[13px] text-bad">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" className="mt-2 h-10" disabled={pending}>
        {pending ? 'Входим…' : 'Войти'}
      </Button>
      <p className="text-center text-[13px] text-muted">
        Нет аккаунта?{' '}
        <Link href="/register" className="font-medium text-text underline underline-offset-2">
          Зарегистрировать компанию
        </Link>
      </p>
    </form>
  );
}
