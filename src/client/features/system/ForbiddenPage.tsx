import { Link } from 'react-router';

/** Vista controlada de acceso denegado (403) para rutas sin permiso. */
export default function ForbiddenPage() {
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
      <p className="text-5xl font-bold tracking-tight text-red-600">403</p>
      <h1 className="mt-3 text-xl font-semibold text-slate-900">Acceso denegado</h1>
      <p className="mt-2 text-sm text-slate-600">Su rol no dispone de permisos para consultar esta sección. Si cree que es un error, contacte con un administrador.</p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        Volver al inicio
      </Link>
    </section>
  );
}
