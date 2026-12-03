import type { ReactNode } from 'react';

export function CenteredCard({ title, subtitle = 'Acesse sua conta para continuar.', children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#11101b] px-4 py-6 text-slate-100 sm:px-6 sm:py-8 lg:p-10">
      <div className="mx-auto grid min-h-[calc(100vh-3rem)] max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[#1d1b2b] shadow-2xl shadow-black/30 md:min-h-[calc(100vh-5rem)] md:grid-cols-[0.9fr_1.1fr]">
        <aside className="relative hidden overflow-hidden bg-[#171521] px-10 py-12 text-white md:flex md:flex-col md:justify-between lg:px-14">
          <div className="absolute -right-28 -top-24 h-80 w-80 rounded-full border border-violet-300/15" />
          <div className="absolute -bottom-36 -left-24 h-96 w-96 rounded-full border border-violet-300/10" />
          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-violet-700 text-sm font-bold tracking-wide text-white shadow-lg shadow-violet-950/40">BF</div>
              <span className="text-lg font-semibold tracking-tight">BarberFlow</span>
            </div>
            <div className="mt-24 max-w-md">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-violet-300">Gestão para barbearias</p>
              <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-tight lg:text-5xl">Sua barbearia, organizada em um só lugar.</h2>
              <p className="mt-5 max-w-sm text-base leading-7 text-slate-300">Agenda, equipe, serviços e financeiro com uma experiência simples para o dia a dia.</p>
            </div>
          </div>
          <div className="relative rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-200">Visão da agenda</span>
              <span className="rounded-full bg-violet-500/20 px-2.5 py-1 text-xs font-medium text-violet-200">Organizada</span>
            </div>
            <div className="mt-5 space-y-3">
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.07] p-3">
                <span className="h-9 w-1 rounded-full bg-violet-400" />
                <div className="flex-1"><div className="h-2 w-24 rounded-full bg-white/70" /><div className="mt-2 h-2 w-16 rounded-full bg-white/25" /></div>
                <span className="h-7 w-7 rounded-full bg-white/10" />
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.07] p-3">
                <span className="h-9 w-1 rounded-full bg-sky-400" />
                <div className="flex-1"><div className="h-2 w-28 rounded-full bg-white/70" /><div className="mt-2 h-2 w-20 rounded-full bg-white/25" /></div>
                <span className="h-7 w-7 rounded-full bg-white/10" />
              </div>
            </div>
          </div>
        </aside>

        <section className="flex items-center justify-center px-6 py-10 sm:px-12 lg:px-16">
          <div className="w-full max-w-md">
            <div className="mb-9 flex items-center gap-3 md:hidden">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-violet-700 text-sm font-bold tracking-wide text-white">BF</div>
              <span className="text-lg font-semibold tracking-tight text-slate-100">BarberFlow</span>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">Acesso à plataforma</p>
              <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-100">{title}</h1>
              <p className="mt-2 text-sm leading-6 text-slate-400">{subtitle}</p>
            </div>
            <div className="mt-8 space-y-5">{children}</div>
          </div>
        </section>
      </div>
    </main>
  );
}

export function FullPageMessage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#11101b] p-6 text-slate-200">{children}</div>;
}
