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
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="block min-h-11 w-full rounded-md border border-slate-300 px-3 text-base text-slate-900 aria-[invalid=true]:border-red-600"
        {...rest}
      />
      {hint && !error ? <p id={`${fieldId}-hint`} className="text-xs text-slate-600">{hint}</p> : null}
      {error ? <p id={`${fieldId}-error`} role="alert" className="text-xs text-red-700">{error}</p> : null}
    </div>
  );
});
