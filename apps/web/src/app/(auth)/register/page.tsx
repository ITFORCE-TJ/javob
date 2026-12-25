import type { Metadata } from 'next';
import { AuthCard } from '@/components/auth/auth-card';
import { RegisterForm } from '@/components/auth/register-form';

export const metadata: Metadata = { title: 'Регистрация' };

export default function RegisterPage() {
  return (
    <AuthCard
      title="Регистрация компании"
      subtitle="Создайте аккаунт компании, затем подключите каналы и настройте AI"
    >
      <RegisterForm />
    </AuthCard>
  );
}
