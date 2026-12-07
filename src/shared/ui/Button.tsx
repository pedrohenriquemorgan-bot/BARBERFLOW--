import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';
interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

const styles: Record<Variant, string> = {
  primary: 'border border-[#2563EB] bg-[#2563EB] text-[#F5F5F5] hover:border-[#1D4ED8] hover:bg-[#1D4ED8] disabled:border-[#454545] disabled:bg-[#454545] disabled:text-[#A0A0A0]',
  secondary: 'border border-[#454545] bg-[#292929] text-[#D4D4D4] hover:border-[#5A5A5A] hover:bg-[#353535] disabled:text-[#929292]',
};

export function Button({ variant = 'primary', loading = false, disabled, children, className = '', ...rest }: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading}
      className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    >
      {loading ? 'Aguarde…' : children}
    </button>
  );
}
