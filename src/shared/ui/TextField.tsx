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
      <label htmlFor={fieldId} className="block text-sm font-medium text-[#D4D4D4]">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="block min-h-12 w-full rounded-xl border border-[#454545] bg-[#2B2B2B] px-4 text-base text-[#E5E5E5] outline-none transition placeholder:text-[#929292] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/20 aria-[invalid=true]:border-[#DC2626]"
        {...rest}
      />
      {hint && !error ? <p id={`${fieldId}-hint`} className="text-xs text-[#A3A3A3]">{hint}</p> : null}
      {error ? <p id={`${fieldId}-error`} role="alert" className="text-xs text-[#F87171]">{error}</p> : null}
    </div>
  );
});
