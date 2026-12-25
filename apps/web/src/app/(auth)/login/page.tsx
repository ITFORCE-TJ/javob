import type { Metadata } from 'next';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';

export const metadata: Metadata = { title: 'Вход' };

/** Layout only. Week 1 wires it to POST /api/v1/auth/login. */
export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-6">
      <Card className="flex w-full max-w-[400px] flex-col gap-6 p-8">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-bold">Javob</span>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-semibold">Вход</h1>
          <p className="text-[13.5px] text-muted">Войдите, чтобы отвечать клиентам вместе с AI</p>
        </div>
        <form className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field
            label="Пароль"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Button type="submit" variant="primary" className="mt-2 h-10">
            Войти
          </Button>
        </form>
      </Card>
    </main>
  );
}
