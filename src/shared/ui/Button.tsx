import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';
interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

const styles: Record<Variant, string> = {
  primary: 'border border-[#2563EB] bg-[#2563EB] text-white hover:border-[#1D4ED8] hover:bg-[#1D4ED8] disabled:border-[#303030] disabled:bg-[#303030] disabled:text-[#71717A]',
  secondary: 'border border-white/15 bg-[#1A1A1A] text-[#E4E4E7] hover:border-white/25 hover:bg-[#222222] disabled:text-[#71717A]',
};

export function Button({ variant = 'primary', loading = false, disabled, children, className = '', ...rest }: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading}
      className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    >
      {loading ? 'Aguarde…' : children}
    </button>
  );
}
