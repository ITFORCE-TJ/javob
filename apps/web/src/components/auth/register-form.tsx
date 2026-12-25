'use client';

import { PASSWORD_MIN_LENGTH } from '@javob/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { authErrorMessage, fieldErrors } from '@/lib/auth-errors';
import { postAuth } from './auth-form';

export function RegisterForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    const failure = await postAuth('register', {
      companyName: form.get('companyName'),
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!failure) {
      router.replace('/inbox');
      router.refresh();
      return;
    }
    setPending(false);
    setError(authErrorMessage(failure));
    setFields(fieldErrors(failure));
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
      <Field
        label="Название компании"
        name="companyName"
        autoComplete="organization"
        required
        hint={fields.companyName}
        aria-invalid={Boolean(fields.companyName)}
      />
      <Field
        label="Ваше имя"
        name="name"
        autoComplete="name"
        required
        hint={fields.name}
        aria-invalid={Boolean(fields.name)}
      />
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
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        required
        hint={fields.password ?? `Не меньше ${PASSWORD_MIN_LENGTH} символов`}
        aria-invalid={Boolean(fields.password)}
      />
      {error && (
        <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-[13px] text-bad">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" className="mt-2 h-10" disabled={pending}>
        {pending ? 'Создаём…' : 'Создать компанию'}
      </Button>
      <p className="text-center text-[13px] text-muted">
        Уже есть аккаунт?{' '}
        <Link href="/login" className="font-medium text-text underline underline-offset-2">
          Войти
        </Link>
      </p>
    </form>
  );
}
