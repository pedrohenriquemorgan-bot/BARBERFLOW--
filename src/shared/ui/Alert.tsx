import type { ReactNode } from 'react';

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  const cls = tone === 'error'
    ? 'border-red-400/30 bg-red-950/40 text-red-200'
    : 'border-blue-400/30 bg-blue-950/30 text-blue-100';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm leading-6 ${cls}`}>
      {children}
    </div>
  );
}
