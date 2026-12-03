import type { HTMLAttributes } from 'react';

interface BrandLogoProps extends HTMLAttributes<HTMLDivElement> {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  darkText?: boolean;
}

const dimensions = {
  sm: { mark: 'h-9 w-9', icon: 22, text: 'text-base' },
  md: { mark: 'h-11 w-11', icon: 27, text: 'text-lg' },
  lg: { mark: 'h-14 w-14', icon: 34, text: 'text-2xl' },
};

export function BrandLogo({ compact = false, size = 'md', darkText = false, className = '', ...props }: BrandLogoProps) {
  const d = dimensions[size];
  return (
    <div className={`inline-flex min-w-0 items-center gap-3 ${className}`} aria-label="BarberFlow" {...props}>
      <span className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-[30%] bg-gradient-to-br from-violet-400 via-violet-600 to-indigo-800 shadow-lg shadow-violet-950/40 ring-1 ring-white/15 ${d.mark}`}>
        <svg width={d.icon} height={d.icon} viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <path d="M10 8.5H22.5C28.3 8.5 31.5 11.3 31.5 16C31.5 19 29.8 21 27.2 22C30.6 22.8 33 25.2 33 29C33 34 29.3 36.5 23 36.5H10V8.5Z" stroke="white" strokeWidth="3.2" strokeLinejoin="round"/>
          <path d="M10 22H24M10 29.5H27" stroke="white" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M10 8.5V36.5" stroke="white" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M7 5.5L13 11.5" stroke="#DDD6FE" strokeWidth="2.2" strokeLinecap="round"/>
        </svg>
        <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-violet-700 bg-fuchsia-300" />
      </span>
      {!compact && (
        <span className={`truncate font-extrabold leading-none tracking-[-0.045em] ${d.text} ${darkText ? 'text-slate-100' : 'text-white'}`}>
          BARBER<span className="text-violet-300">FLOW</span>
        </span>
      )}
    </div>
  );
}
