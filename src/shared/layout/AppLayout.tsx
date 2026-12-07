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
        ? 'border-[#454545] bg-[#343434] text-[#F0F0F0] shadow-sm'
        : 'border-transparent text-[#A3A3A3] hover:border-[#414141] hover:bg-[#303030] hover:text-[#F0F0F0]'
    }`;

  return (
    <div className="min-h-screen bg-[#111111] text-[#D4D4D4]">
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[#383838] bg-[#202020] text-[#E5E5E5] transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[84px]' : 'w-[264px]'
        }`}
      >
        <div className="flex h-[88px] items-center border-b border-[#383838] px-5">
          <Link to="/" className={`flex min-w-0 items-center gap-3 ${collapsed ? 'mx-auto' : ''}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#343434] text-lg font-black tracking-tight text-[#E5E5E5] ring-1 ring-[#505050]">
              BF
            </span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block text-[15px] font-extrabold tracking-[0.12em] text-[#E5E5E5]">BARBERFLOW</span>
                <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.16em] text-[#929292]">GESTÃO PARA BARBEARIAS</span>
              </span>
            )}
          </Link>
        </div>

        <div className="px-5 pt-6">
          {!collapsed && (
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#929292]">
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
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#3B82F6] opacity-0 group-[.active]:opacity-100" />
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[#383838] p-3">
          <Link
            to="/onboarding"
            title={collapsed ? 'Barbearias' : undefined}
            className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-[#A3A3A3] transition hover:bg-[#303030] hover:text-[#E5E5E5]"
          >
            <span className="flex h-6 w-7 items-center justify-center text-lg">＋</span>
            {!collapsed && <span>Minhas barbearias</span>}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm text-[#929292] transition hover:bg-[#303030] hover:text-[#E5E5E5]"
          >
            <span className="flex h-6 w-7 items-center justify-center text-lg">{collapsed ? '→' : '←'}</span>
            {!collapsed && <span>Recolher menu</span>}
          </button>

          {!collapsed && (
            <p className="px-3 pb-2 pt-4 text-[10px] leading-5 text-[#929292]">
              Sua arte merece uma gestão à altura.
            </p>
          )}
        </div>
      </aside>

      <div className={`min-h-screen transition-[padding] duration-200 ${collapsed ? 'lg:pl-[84px]' : 'lg:pl-[264px]'}`}>
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-[#383838] bg-[#181818]/95 px-4 backdrop-blur-xl sm:px-8">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#E5E5E5]">
              {active?.barbershop.name ?? 'BarberFlow'}
            </p>
            <p className="hidden text-xs text-[#929292] sm:block">
              Sua arte merece uma gestão à altura.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="max-w-48 truncate text-sm font-medium text-[#D4D4D4]">
                {user?.email}
              </p>
              <p className="text-[11px] text-[#929292]">
                {isOwner ? 'Proprietário' : 'Profissional'}
              </p>
            </div>
            <div className="hidden h-9 w-9 items-center justify-center rounded-full border border-[#454545] bg-[#303030] text-xs font-bold text-[#E5E5E5] sm:flex">
              {(user?.email?.[0] ?? 'B').toUpperCase()}
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-[#454545] bg-[#252525] px-3 py-2 text-xs font-semibold text-[#B8B8B8] transition hover:border-[#5A5A5A] hover:bg-[#333333] hover:text-[#E5E5E5]"
            >
              Sair
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 pb-28 sm:px-8 lg:px-10 lg:py-9 lg:pb-10">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[#383838] bg-[#202020]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-around">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition ${
                  isActive ? 'bg-[#343434] text-[#E5E5E5]' : 'text-[#929292]'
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
