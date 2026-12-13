import { Link } from 'react-router';

/** Vista 404 de la SPA para rutas de cliente inexistentes. */
export default function NotFoundPage() {
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
      <p className="text-5xl font-bold tracking-tight text-brand-700">404</p>
      <h1 className="mt-3 text-xl font-semibold text-slate-900">Página no encontrada</h1>
      <p className="mt-2 text-sm text-slate-600">La dirección solicitada no existe o todavía no está disponible en InvoiceH.</p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        Volver a Estado del Sistema
      </Link>
    </section>
  );
}
