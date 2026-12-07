import type { ReactNode } from 'react';

export function CenteredCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 text-white">
      <div className="mb-6">
        <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-[#71717A]">BARBERFLOW</p>
        <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
      </div>
      <div className="space-y-4 rounded-xl border border-white/10 bg-[#141414] p-5 shadow-panel sm:p-7">{children}</div>
    </main>
  );
}

export function FullPageMessage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] p-6 text-[#D4D4D8]">{children}</div>;
}
