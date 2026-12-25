import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthCard } from '@/components/auth/auth-card';
import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = { title: 'Вход' };

export default function LoginPage() {
  return (
    <AuthCard title="Вход" subtitle="Войдите, чтобы отвечать клиентам вместе с AI">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}
