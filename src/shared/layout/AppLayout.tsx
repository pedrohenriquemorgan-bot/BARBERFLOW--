import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { getSubscriptionAccess } from '@/features/barbershops/api';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { BrandLogo } from '@/shared/ui/BrandLogo';

const navigation = [
  { to: '/app', label: 'Visão geral', icon: '⌂', owner: false },
  { to: '/solicitacoes', label: 'Agenda', icon: '▦', owner: false },
  { to: '/minhas-anotacoes', label: 'Minhas anotações', icon: '▤', owner: false, barber: true },
  { to: '/catalogo', label: 'Catálogo', icon: '✂', owner: true },
  { to: '/equipe', label: 'Equipe e acessos', icon: '♙', owner: true },
  { to: '/financeiro', label: 'Financeiro', icon: '◈', owner: true },
  { to: '/assinatura', label: 'Assinatura', icon: '◎', owner: true },
  { to: '/flow-ia', label: 'Flow.IA', icon: '✦', owner: true },
];

function SubscriptionBlocked({ shopName, reason, onSignOut }: { shopName: string; reason: string; onSignOut: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#111111] px-4 py-10 text-[#E5E5E5]">
      <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-[#242424] p-6 shadow-2xl sm:p-9">
        <div className="mb-8 flex items-center justify-between gap-4">
          <BrandLogo size="md" />
          <button type="button" onClick={onSignOut} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-slate-300 transition hover:bg-white/5">Sair</button>
        </div>
        <span className="inline-flex rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200">Acesso operacional bloqueado</span>
        <h1 className="mt-5 text-2xl font-bold text-white">Regularize a assinatura da sua barbearia</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">{shopName} não possui uma assinatura paga e vigente. Agenda, catálogo operacional e financeiro permanecem indisponíveis até a confirmação do pagamento.</p>
        <div className="mt-6 rounded-2xl border border-white/10 bg-[#1B1B1B] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Situação</p>
          <p className="mt-2 text-sm leading-6 text-slate-200">{reason}</p>
        </div>
        <div className="mt-6 rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/10 p-5">
          <p className="text-sm font-semibold text-white">Plano BarberFlow</p>
          <p className="mt-2 text-3xl font-bold text-white">R$ 39,99 <span className="text-sm font-medium text-slate-400">/ mês</span></p>
          <p className="mt-2 text-sm leading-6 text-slate-300">Sem período de teste gratuito. Escolha uma forma de pagamento para continuar usando a agenda, a equipe, o catálogo e o financeiro.</p>
          <Link to="/assinatura" className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition hover:bg-blue-500">Escolher forma de pagamento</Link>
        </div>
        <p className="mt-5 text-xs leading-5 text-slate-500">Se você acredita que já pagou, não tente contratar novamente. Aguarde a confirmação ou entre em contato com o suporte.</p>
        <Link to="/" className="mt-5 inline-flex text-sm font-medium text-slate-400 hover:text-white">Voltar à página pública</Link>
      </section>
    </main>
  );
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { user, signOut } = useAuth();
  const { active } = useBarbershops();
  const isOwner = active?.membership.role === 'owner';
  const accessQuery = useQuery({
    queryKey: ['subscription-access', active?.barbershop.id],
    queryFn: () => getSubscriptionAccess(active!.barbershop.id),
    enabled: Boolean(active),
  });
  const isBarber = active?.membership.role === 'barber';
  const items = navigation.filter((item) => (!item.owner || isOwner) && (!('barber' in item) || isBarber));
  const linkClass = (isActive: boolean) =>
    `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-all duration-200 ${
      isActive ? 'bg-[#2563EB] text-white shadow-lg shadow-black/30' : 'text-slate-400 hover:bg-[#343434] hover:text-[#E5E5E5]'
    }`;

  if (active && (accessQuery.isLoading || accessQuery.isPending)) {
    return <div className="flex min-h-screen items-center justify-center bg-[#111111] p-6 text-sm text-slate-300" role="status">Verificando a assinatura…</div>;
  }

  if (active && (accessQuery.isError || !accessQuery.data?.operational)) {
    const access = accessQuery.data;
    const reason = accessQuery.isError
      ? 'Não foi possível confirmar a assinatura com segurança. Por precaução, o acesso operacional permanece bloqueado.'
      : !access
        ? 'Nenhuma assinatura foi encontrada para esta barbearia.'
        : access.status === 'past_due'
          ? 'Pagamento pendente ou vencido.'
          : access.status === 'cancelled'
            ? 'Assinatura cancelada.'
            : access.status === 'trialing'
              ? access.trial_ends_at && new Date(access.trial_ends_at).getTime() <= Date.now()
                ? 'Seu período gratuito de 7 dias terminou.'
                : 'O período de avaliação está temporariamente indisponível.'
              : 'Assinatura bloqueada ou período contratado encerrado.';
    return <SubscriptionBlocked shopName={active.barbershop.name} reason={reason} onSignOut={() => void signOut()} />;
  }

  return (
    <div className="min-h-screen bg-[#111111] text-[#D4D4D4]">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-white/10 bg-[#242424] text-white transition-all duration-200 lg:flex ${collapsed ? 'w-20' : 'w-64'}`}>
        <div className="flex h-20 items-center border-b border-white/10 px-5">
          <Link to="/app" className="mx-auto block"><BrandLogo compact={collapsed} size="md" /></Link>
        </div>
        <nav className="flex-1 space-y-2 px-3 py-6">
          {!collapsed && <p className="mb-4 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Menu principal</p>}
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/app'} title={collapsed ? item.label : undefined} className={({ isActive }) => linkClass(isActive)}>
              <span className="w-7 text-center text-xl">{item.icon}</span>{!collapsed && <span>{item.label}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 border-t border-white/10 p-3">
          <Link to="/onboarding" title={collapsed ? 'Barbearias' : undefined} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white">
            <span className="w-7 text-center text-xl">＋</span>{!collapsed && <span>Barbearias</span>}
          </Link>
          <button type="button" onClick={() => setCollapsed(!collapsed)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white">
            <span className="w-7 text-center text-xl">{collapsed ? '→' : '←'}</span>{!collapsed && <span>Recolher menu</span>}
          </button>
        </div>
      </aside>
      <div className={`min-h-screen transition-all duration-200 ${collapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 flex h-20 items-center justify-between border-b border-white/10 bg-[#1C1C1C]/95 px-4 backdrop-blur-xl sm:px-8">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">{active?.barbershop.name ?? 'BarberFlow'}</p>
            <p className="hidden text-xs text-slate-500 sm:block">Sua arte merece uma gestão à altura.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block"><p className="max-w-48 truncate text-sm font-medium text-slate-200">{user?.email}</p><p className="text-xs text-slate-500">{isOwner ? 'Proprietário' : 'Profissional'}</p></div>
            <button type="button" onClick={() => void signOut()} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-[#2563EB]/50 hover:bg-[#2563EB]/10 hover:text-[#E5E5E5]">Sair</button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 pb-28 sm:px-8 lg:py-8 lg:pb-8"><Outlet /></main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#242424]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-around">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/app'} className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-medium transition ${isActive ? 'bg-[#2563EB]/15 text-[#93C5FD]' : 'text-slate-500'}`}>
              <span className="text-xl">{item.icon}</span><span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
