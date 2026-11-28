import { AlertCircle } from 'lucide-react';
import { useId, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';

interface BaseFieldProps {
  label: string;
  error?: string;
  hint?: string;
  requiredMark?: boolean;
}

export interface TextFieldProps
  extends BaseFieldProps,
    Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id?: string;
}

export function TextField({
  id: providedId,
  label,
  error,
  hint,
  requiredMark,
  className = '',
  ...rest
}: TextFieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-900">
        {label}
        {requiredMark && (
          <span className="ms-1 text-rose-700" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`block min-h-11 w-full rounded-lg border bg-white px-3.5 py-2 text-sm text-slate-900 transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-700 disabled:bg-slate-100 disabled:text-slate-500 ${
          error ? 'border-rose-600' : 'border-slate-500 hover:border-slate-700'
        } ${className}`}
        {...rest}
      />
      {hint && !error && (
        <p id={hintId} className="text-xs text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

export interface SelectFieldProps
  extends BaseFieldProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id?: string;
}

export function SelectField({
  id: providedId,
  label,
  error,
  hint,
  requiredMark,
  className = '',
  children,
  ...rest
}: SelectFieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-900">
        {label}
        {requiredMark && (
          <span className="ms-1 text-rose-700" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <select
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`block min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-700 disabled:bg-slate-100 disabled:text-slate-500 ${
          error ? 'border-rose-600' : 'border-slate-500 hover:border-slate-700'
        } ${className}`}
        {...rest}
      >
        {children}
      </select>
      {hint && !error && (
        <p id={hintId} className="text-xs text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function FormErrorBanner({
  title = 'Could not complete request',
  message,
  details
}: {
  title?: string;
  message: string;
  details?: Array<{ field?: string; message: string }>;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-3 text-sm text-rose-900"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-700" strokeWidth={2} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-rose-800">{message}</p>
        {details && details.length > 0 && (
          <ul className="list-disc space-y-0.5 ps-4 text-xs text-rose-800">
            {details.map((d, idx) => (
              <li key={`${d.field ?? 'detail'}-${idx}`}>
                {d.field ? <span className="font-medium">{d.field}: </span> : null}
                {d.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
