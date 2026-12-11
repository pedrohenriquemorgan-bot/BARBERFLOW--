import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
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
  email: z.string().trim().email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe a senha.'),
});
type Values = z.infer<typeof schema>;

function getLoginErrorMessage(message?: string) {
  if (/failed to fetch|fetch failed|network|load failed/i.test(message ?? '')) {
    return 'Não foi possível conectar ao servidor de autenticação. Verifique se o Supabase está iniciado e tente novamente.';
  }
  return 'Não foi possível entrar. Confira o e-mail e a senha e, se necessário, confirme seu endereço de e-mail.';
}

export function LoginPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isBarberLogin = searchParams.get('tipo') === 'barbeiro';
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) });

  if (session) return <Navigate to={isBarberLogin ? '/barbeiro/entrar' : '/app'} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword(values);
      if (authError) {
        setError(getLoginErrorMessage(authError.message));
        return;
      }
      const from = (location.state as { from?: string } | null)?.from;
      navigate(isBarberLogin ? '/barbeiro/entrar' : from && from.startsWith('/') ? from : '/app', { replace: true });
    } catch (authError) {
      setError(getLoginErrorMessage(authError instanceof Error ? authError.message : undefined));
    }
  });

  return (
    <CenteredCard title="Entre na sua conta" subtitle={isBarberLogin ? "Acesse sua conta para solicitar entrada na barbearia." : "Acesse sua conta para continuar gerenciando sua barbearia."}>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField label="E-mail" type="email" autoComplete="email" placeholder="voce@exemplo.com" error={formState.errors.email?.message} {...register('email')} />
        <TextField label="Senha" type="password" autoComplete="current-password" placeholder="Digite sua senha" error={formState.errors.password?.message} {...register('password')} />
        <Button type="submit" loading={formState.isSubmitting} className="mt-2 w-full rounded-xl">Entrar</Button>
      </form>
      <p className="text-center text-sm text-slate-500">
        Ainda não tem conta? <Link to={isBarberLogin ? "/cadastro?tipo=barbeiro" : "/cadastro"} className="font-semibold text-brand-700 underline-offset-4 hover:underline">Criar conta</Link>
      </p>
    </CenteredCard>
  );
}
