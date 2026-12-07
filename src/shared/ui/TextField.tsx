import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes } from 'react';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}

export const TextField = forwardRef<HTMLInputElement, Props>(function TextField(
  { label, error, hint, id, ...rest },
  ref,
) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-[#E4E4E7]">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="block min-h-11 w-full rounded-lg border border-white/10 bg-[#171717] px-3 text-base text-white placeholder:text-[#71717A] outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 aria-[invalid=true]:border-[#DC2626]"
        {...rest}
      />
      {hint && !error ? <p id={`${fieldId}-hint`} className="text-xs text-[#A1A1AA]">{hint}</p> : null}
      {error ? <p id={`${fieldId}-error`} role="alert" className="text-xs text-[#F87171]">{error}</p> : null}
    </div>
  );
});
