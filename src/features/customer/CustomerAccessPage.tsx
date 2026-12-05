import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/shared/lib/supabase';

export function CustomerAccessPage({ mode }: { mode: 'login' | 'signup' }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  if (session) return <Navigate to="/cliente" replace />;
  const isSignup = mode === 'signup';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isSignup) {
        const { data, error: authError } = await supabase.auth.signUp({
          email, password,
          options: { data: { full_name: name.trim(), account_type: 'customer' }, emailRedirectTo: `${window.location.origin}/cliente/entrar` },
        });
        if (authError) throw authError;
        if (data.session) navigate('/cliente', { replace: true });
        else setSent(true);
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
        navigate('/cliente', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#101112] px-4 py-10 text-slate-100">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1b1d1e] p-6 shadow-2xl sm:p-8">
        <Link to="/" className="text-lg font-black tracking-[0.16em] text-white">BARBER<span className="text-[#c58a5a]">FLOW</span></Link>
        {sent ? <><h1 className="mt-8 text-2xl font-bold">Confira seu e-mail</h1><p className="mt-3 text-sm leading-6 text-slate-400">Enviamos as instruções para confirmar seu cadastro. Depois, entre para acessar sua área de cliente.</p><Link to="/cliente/entrar" className="mt-6 inline-flex text-sm font-semibold text-[#e0b58f]">Ir para o login</Link></> : <>
          <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Área do cliente</p>
          <h1 className="mt-2 text-2xl font-bold">{isSignup ? 'Crie sua conta' : 'Acesse sua conta'}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">{isSignup ? 'Tenha seu histórico e suas preferências reunidos em um só lugar. O cadastro é opcional.' : 'Entre para consultar sua área pessoal no BarberFlow.'}</p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            {isSignup ? <label className="block space-y-2 text-xs font-semibold text-slate-400">NOME COMPLETO<input required minLength={2} value={name} onChange={e => setName(e.target.value)} autoComplete="name" className="min-h-12 w-full rounded-xl border border-white/10 bg-black/20 px-4 text-sm text-white outline-none focus:border-[#c58a5a]" placeholder="Seu nome"/></label> : null}
            <label className="block space-y-2 text-xs font-semibold text-slate-400">E-MAIL<input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" className="min-h-12 w-full rounded-xl border border-white/10 bg-black/20 px-4 text-sm text-white outline-none focus:border-[#c58a5a]" placeholder="voce@email.com"/></label>
            <label className="block space-y-2 text-xs font-semibold text-slate-400">SENHA<input required minLength={isSignup ? 10 : 1} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={isSignup ? 'new-password' : 'current-password'} className="min-h-12 w-full rounded-xl border border-white/10 bg-black/20 px-4 text-sm text-white outline-none focus:border-[#c58a5a]" placeholder={isSignup ? 'Mínimo de 10 caracteres' : 'Sua senha'}/></label>
            {error ? <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200">{error}</p> : null}
            <button disabled={busy} className="min-h-12 w-full rounded-xl bg-[#a96f43] px-4 text-sm font-bold text-white transition hover:bg-[#bd8052] disabled:opacity-60">{busy ? 'Aguarde…' : isSignup ? 'Criar conta de cliente' : 'Entrar'}</button>
          </form>
          <p className="mt-6 text-center text-sm text-slate-500">{isSignup ? 'Já tem uma conta?' : 'Ainda não tem conta?'} <Link to={isSignup ? '/cliente/entrar' : '/cliente/cadastro'} className="font-semibold text-[#e0b58f]">{isSignup ? 'Entrar' : 'Criar conta'}</Link></p>
        </>}
        <p className="mt-7 border-t border-white/10 pt-5 text-center text-xs leading-5 text-slate-500">Você continua podendo pesquisar e agendar sem criar conta. <Link to="/" className="text-[#d6a77e]">Voltar à busca</Link></p>
      </section>
    </main>
  );
}
