import type { ReactNode } from 'react';
import { formatUtcInstant, Modal } from '../../components/ui';

export function formatUtcShort(iso: string): string {
  return formatUtcInstant(iso).utc;
}

export function SimpleField({
  id,
  label,
  required,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string | undefined;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-600">*</span>}
      </label>
      {children}
      {error !== undefined ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : (
        hint !== undefined && <div className="text-xs text-slate-500">{hint}</div>
      )}
    </div>
  );
}

export function SimpleModal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <Modal title={title} onClose={onClose}>
      {children}
    </Modal>
  );
}
