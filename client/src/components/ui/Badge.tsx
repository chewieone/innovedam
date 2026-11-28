import type { ReactNode } from 'react';

export type BadgeVariant =
  | 'neutral'
  | 'primary'
  | 'open'
  | 'closed'
  | 'confidential'
  | 'reversed';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-slate-100 text-slate-800 border-slate-300',
  primary: 'bg-blue-50 text-blue-900 border-blue-300',
  open: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  closed: 'bg-slate-100 text-slate-700 border-slate-300 border-dashed',
  confidential: 'bg-amber-50 text-amber-900 border-amber-400',
  reversed: 'bg-rose-50 text-rose-900 border-rose-300'
};

export function Badge({
  variant = 'neutral',
  className = '',
  children
}: {
  variant?: BadgeVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
