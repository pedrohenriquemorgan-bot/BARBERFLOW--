import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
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

function getSignupErrorMessage(message?: string) {
  if (/failed to fetch|fetch failed|network|load failed/i.test(message ?? '')) {
    return 'Não foi possível conectar ao servidor de autenticação. O cadastro não foi concluído. Verifique se o Supabase está iniciado e tente novamente.';
  }
  return message || 'Não foi possível criar sua conta. Tente novamente.';
}

export function SignupPage() {
  const { session } = useAuth();
  const [searchParams] = useSearchParams();
  const isBarberSignup = searchParams.get('tipo') === 'barbeiro';
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) });

  if (session) return <Navigate to={isBarberSignup ? '/barbeiro/entrar' : '/app'} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email: values.email,
        password: values.password,
        options: { data: { full_name: values.fullName, account_type: isBarberSignup ? 'barber' : 'business' }, emailRedirectTo: `${window.location.origin}${isBarberSignup ? '/barbeiro/entrar' : '/login'}` },
      });
      if (authError) {
        setError(getSignupErrorMessage(authError.message));
        return;
      }
      if (!data.session) setCheckEmail(true);
    } catch (authError) {
      setError(getSignupErrorMessage(authError instanceof Error ? authError.message : undefined));
    }
  });

  if (checkEmail) {
    return (
      <CenteredCard title="Confira seu e-mail" subtitle="Falta apenas confirmar o endereço para concluir o cadastro.">
        <Alert tone="info">O cadastro foi recebido. Se estiver usando o Supabase local, a mensagem de confirmação fica no painel de e-mails de teste (Inbucket), e não na sua caixa de entrada real. Para enviar e-mails reais em produção, será necessário configurar um provedor SMTP.</Alert>
        <Link to={isBarberSignup ? "/login?tipo=barbeiro" : "/login"} className="inline-flex text-sm font-semibold text-brand-700 underline-offset-4 hover:underline">Voltar para o login</Link>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard title={isBarberSignup ? "Crie sua conta de barbeiro" : "Crie sua conta"} subtitle={isBarberSignup ? "Depois, informe o código da barbearia para solicitar entrada." : "Cadastre-se para começar a organizar sua barbearia."}>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField label="Nome completo" autoComplete="name" placeholder="Seu nome" error={formState.errors.fullName?.message} {...register('fullName')} />
        <TextField label="E-mail" type="email" autoComplete="email" placeholder="voce@exemplo.com" error={formState.errors.email?.message} {...register('email')} />
        <TextField label="Senha" type="password" autoComplete="new-password" placeholder="Crie uma senha" hint="Use pelo menos 10 caracteres." error={formState.errors.password?.message} {...register('password')} />
        <Button type="submit" loading={formState.isSubmitting} className="mt-2 w-full rounded-xl">Criar conta</Button>
      </form>
      <p className="text-center text-sm text-slate-500">
        Já tem uma conta? <Link to={isBarberSignup ? "/login?tipo=barbeiro" : "/login"} className="font-semibold text-brand-700 underline-offset-4 hover:underline">Entrar</Link>
      </p>
    </CenteredCard>
  );
}
