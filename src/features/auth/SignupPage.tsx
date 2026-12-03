import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { CenteredCard } from '@/shared/ui/Screen';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Informe seu nome.').max(120),
  email: z.string().trim().email('Informe um e-mail válido.'),
  password: z.string().min(10, 'A senha deve ter ao menos 10 caracteres.').max(72),
});
type Values = z.infer<typeof schema>;

export function SignupPage() {
  const { session } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) });

  if (session) return <Navigate to="/" replace />;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    const { data, error: authError } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: { data: { full_name: values.fullName }, emailRedirectTo: `${window.location.origin}/login` },
    });
   if (authError) {
  console.error('Erro original do cadastro:', authError);
  setError(authError.message);
  return;
}
    if (!data.session) setCheckEmail(true);
  });

  if (checkEmail) {
    return (
      <CenteredCard title="Confirme seu e-mail">
        <Alert tone="info">Enviamos um link de confirmação. Depois de confirmar, volte e entre na sua conta.</Alert>
        <Link to="/login" className="text-sm font-medium text-brand-700 underline">Ir para o login</Link>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard title="Criar conta">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField label="Nome completo" autoComplete="name" error={formState.errors.fullName?.message} {...register('fullName')} />
        <TextField label="E-mail" type="email" autoComplete="email" error={formState.errors.email?.message} {...register('email')} />
        <TextField label="Senha" type="password" autoComplete="new-password" hint="Mínimo de 10 caracteres." error={formState.errors.password?.message} {...register('password')} />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">Criar conta</Button>
      </form>
      <p className="text-sm text-slate-700">
        Já tem conta? <Link to="/login" className="font-medium text-brand-700 underline">Entrar</Link>
      </p>
    </CenteredCard>
  );
}
