import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';

const navigation = [
  { to: '/', label: 'Visão geral', icon: '⌂', owner: false },
  { to: '/solicitacoes', label: 'Agenda', icon: '▦', owner: false },
  { to: '/catalogo', label: 'Catálogo', icon: '✂', owner: true },
  { to: '/financeiro', label: 'Financeiro', icon: '◈', owner: true },
];

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { user, signOut } = useAuth();
  const { active } = useBarbershops();

  const isOwner = active?.membership.role === 'owner';
  const items = navigation.filter((item) => !item.owner || isOwner);

  const linkClass = (isActive: boolean) =>
    `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-violet-600 text-white shadow-lg shadow-violet-950/20'
        : 'text-slate-400 hover:bg-white/5 hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-[#f6f5f8] text-slate-900">
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-white/10 bg-[#171521] text-white transition-all duration-200 lg:flex ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-5">
          {!collapsed ? (
            <Link to="/" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-xl font-bold">
                B
              </span>
              <span className="text-lg font-bold tracking-wide">BARBERFLOW</span>
            </Link>
          ) : (
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-xl font-bold">
              B
            </span>
          )}
        </div>

        <nav className="flex-1 space-y-2 px-3 py-6">
          {!collapsed && (
            <p className="mb-4 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
              Menu principal
            </p>
          )}

          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) => linkClass(isActive)}
            >
              <span className="w-7 text-center text-xl">{item.icon}</span>
              {!collapsed && <span>{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-3">
          <Link
            to="/onboarding"
            title={collapsed ? 'Barbearias' : undefined}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            <span className="w-7 text-center text-xl">＋</span>
            {!collapsed && <span>Barbearias</span>}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            <span className="w-7 text-center text-xl">{collapsed ? '→' : '←'}</span>
            {!collapsed && <span>Recolher menu</span>}
          </button>
        </div>
      </aside>

      <div className={`min-h-screen transition-all duration-200 ${collapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 flex h-20 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-8">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {active?.barbershop.name ?? 'BarberFlow'}
            </p>
            <p className="hidden text-xs text-slate-500 sm:block">
              Gestão inteligente para sua barbearia
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="max-w-48 truncate text-sm font-medium text-slate-800">
                {user?.email}
              </p>
              <p className="text-xs text-slate-500">
                {isOwner ? 'Proprietário' : 'Profissional'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
            >
              Sair
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 pb-28 sm:px-8 lg:py-8 lg:pb-8">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-around">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-medium transition ${
                  isActive ? 'text-violet-700' : 'text-slate-500'
                }`
              }
            >
              <span className="text-xl">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
