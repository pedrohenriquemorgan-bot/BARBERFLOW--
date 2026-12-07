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
    `group flex items-center gap-3 rounded-lg border px-3 py-3 text-sm font-medium transition-all duration-150 ${
      isActive
        ? 'border-white bg-white text-[#0A0A0A] shadow-sm'
        : 'border-transparent text-[#A1A1AA] hover:border-white/10 hover:bg-white/[0.06] hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5]">
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-white/[0.08] bg-[#101010] text-white transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[84px]' : 'w-[264px]'
        }`}
      >
        <div className="flex h-[88px] items-center border-b border-white/[0.08] px-5">
          <Link to="/" className={`flex min-w-0 items-center gap-3 ${collapsed ? 'mx-auto' : ''}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-lg font-black tracking-tight text-[#0A0A0A]">
              BF
            </span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block text-[15px] font-extrabold tracking-[0.12em] text-white">BARBERFLOW</span>
                <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.16em] text-[#71717A]">GESTÃO PARA BARBEARIAS</span>
              </span>
            )}
          </Link>
        </div>

        <div className="px-5 pt-6">
          {!collapsed && (
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#62626B]">
              Workspace
            </p>
          )}
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) => linkClass(isActive)}
            >
              <span className="flex h-6 w-7 shrink-0 items-center justify-center text-lg leading-none">{item.icon}</span>
              {!collapsed && <span>{item.label}</span>}
              {!collapsed && item.to === '/' && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#2563EB] opacity-0 group-[.active]:opacity-100" />
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/[0.08] p-3">
          <Link
            to="/onboarding"
            title={collapsed ? 'Barbearias' : undefined}
            className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-[#A1A1AA] transition hover:bg-white/[0.06] hover:text-white"
          >
            <span className="flex h-6 w-7 items-center justify-center text-lg">＋</span>
            {!collapsed && <span>Minhas barbearias</span>}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm text-[#71717A] transition hover:bg-white/[0.06] hover:text-white"
          >
            <span className="flex h-6 w-7 items-center justify-center text-lg">{collapsed ? '→' : '←'}</span>
            {!collapsed && <span>Recolher menu</span>}
          </button>

          {!collapsed && (
            <p className="px-3 pb-2 pt-4 text-[10px] leading-5 text-[#52525B]">
              Sua arte merece uma gestão à altura.
            </p>
          )}
        </div>
      </aside>

      <div className={`min-h-screen transition-[padding] duration-200 ${collapsed ? 'lg:pl-[84px]' : 'lg:pl-[264px]'}`}>
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-white/[0.08] bg-[#0A0A0A]/95 px-4 backdrop-blur-xl sm:px-8">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">
              {active?.barbershop.name ?? 'BarberFlow'}
            </p>
            <p className="hidden text-xs text-[#71717A] sm:block">
              Sua arte merece uma gestão à altura.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="max-w-48 truncate text-sm font-medium text-[#E4E4E7]">
                {user?.email}
              </p>
              <p className="text-[11px] text-[#71717A]">
                {isOwner ? 'Proprietário' : 'Profissional'}
              </p>
            </div>
            <div className="hidden h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#1C1C1C] text-xs font-bold text-white sm:flex">
              {(user?.email?.[0] ?? 'B').toUpperCase()}
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-[#A1A1AA] transition hover:border-white/25 hover:bg-white/[0.06] hover:text-white"
            >
              Sair
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 pb-28 sm:px-8 lg:px-10 lg:py-9 lg:pb-10">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#101010]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-around">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition ${
                  isActive ? 'text-white' : 'text-[#71717A]'
                }`
              }
            >
              <span className="text-lg">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
