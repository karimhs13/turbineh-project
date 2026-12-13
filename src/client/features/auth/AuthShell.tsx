import type { ReactNode } from 'react';

/** Marco de las pantallas públicas (sin barra lateral): marca, aviso de entorno y tarjeta central. */
export default function AuthShell({ title, subtitle, children, aside }: { title: string; subtitle?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-lg font-bold text-white shadow-sm">H</span>
          <span className="leading-tight">
            <span className="block text-base font-semibold tracking-tight text-slate-900">InvoiceH</span>
            <span className="block text-xs text-slate-500">TurbineH</span>
          </span>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />
          <span className="hidden sm:inline">Entorno local · </span>Datos sintéticos
        </span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:items-center sm:py-12">
        <div className="w-full max-w-md space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
            {subtitle !== undefined && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </section>
          {aside}
        </div>
      </main>
    </div>
  );
}
