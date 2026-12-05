import { Link, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { FullPageMessage } from '@/shared/ui/Screen';
import { supabase } from '@/shared/lib/supabase';

export function CustomerRequireAuth() {
  const { session, loading, accountType, accountTypeLoading } = useAuth();
  if (loading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (!session) return <Navigate to="/cliente/entrar" replace />;
  if (accountTypeLoading) return <FullPageMessage>Verificando sua conta…</FullPageMessage>;
  if (accountType === 'business') return <Navigate to="/app" replace />;
  if (accountType !== 'customer') return <FullPageMessage>Não foi possível validar o tipo da sua conta. Entre novamente.</FullPageMessage>;
  return <Outlet />;
}

const stats = [
  { label: 'Agendamentos', value: '—', detail: 'Seu histórico aparecerá aqui' },
  { label: 'Barbearias visitadas', value: '—', detail: 'Estabelecimentos diferentes' },
  { label: 'Atendimentos concluídos', value: '—', detail: 'Reservas finalizadas' },
  { label: 'Próximo horário', value: '—', detail: 'Nenhum dado vinculado ainda' },
];

export function CustomerDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const name = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Cliente';

  async function handleSignOut() {
    await supabase.auth.signOut();
    navigate('/', { replace: true });
  }

  return (
    <main className="min-h-screen bg-[#101112] text-slate-100">
      <header className="border-b border-white/10 bg-[#17191a]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="text-xl font-black tracking-[0.16em] text-white">BARBER<span className="text-[#c58a5a]">FLOW</span></Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-400 sm:inline">{user?.email}</span>
            <button onClick={handleSignOut} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:border-[#c58a5a]/40">Sair</button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-9 sm:px-6 sm:py-12">
        <section className="relative overflow-hidden rounded-3xl border border-[#c58a5a]/20 bg-[#1b1d1e] p-6 sm:p-9">
          <div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full bg-[#a96f43]/10 blur-3xl" />
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#d6a77e]">Minha área</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">Olá, {name}.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Acompanhe seus agendamentos, descubra novos lugares e tenha seu histórico de cuidados em um só lugar.</p>
          <Link to="/" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-[#a96f43] px-5 text-sm font-bold text-white transition hover:bg-[#bd8052]">Encontrar uma barbearia <span className="ml-2">→</span></Link>
        </section>

        <section className="mt-9">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c58a5a]">Visão geral</p><h2 className="mt-2 text-2xl font-bold text-white">Suas estatísticas</h2></div>
            <span className="text-xs text-slate-500">Dados pessoais da sua conta</span>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => <article key={stat.label} className="rounded-2xl border border-white/10 bg-[#1b1d1e] p-5"><p className="text-sm font-medium text-slate-400">{stat.label}</p><p className="mt-4 text-3xl font-black text-[#f0d8c1]">{stat.value}</p><p className="mt-2 text-xs text-slate-500">{stat.detail}</p></article>)}
          </div>
          <div className="mt-5 rounded-2xl border border-amber-400/15 bg-amber-400/[0.04] p-5">
            <p className="text-sm font-semibold text-amber-100">Estamos preparando seu histórico</p>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">Sua conta já pode ser acessada. A integração segura dos agendamentos feitos em diferentes barbearias será ativada após a criação da identidade global de cliente no banco de dados. Nenhuma estatística será inventada ou exibida antes de termos esses dados.</p>
          </div>
        </section>

        <section className="mt-9 grid gap-4 md:grid-cols-2">
          <article className="rounded-2xl border border-white/10 bg-[#1b1d1e] p-5"><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Agendamentos</p><h3 className="mt-2 text-lg font-bold">Seus próximos atendimentos</h3><p className="mt-2 text-sm leading-6 text-slate-400">Em breve, você poderá consultar solicitações pendentes, horários confirmados e seu histórico nesta área.</p></article>
          <article className="rounded-2xl border border-white/10 bg-[#1b1d1e] p-5"><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Favoritos</p><h3 className="mt-2 text-lg font-bold">Suas barbearias preferidas</h3><p className="mt-2 text-sm leading-6 text-slate-400">Estamos preparando uma lista para guardar estabelecimentos e encontrar seus serviços favoritos com facilidade.</p></article>
        </section>
      </div>
    </main>
  );
}
