import type { AccesoVia, EstadoCliente } from '../../../shared/schemas/clients';
import type { IdiomaContacto, RolContacto } from '../../../shared/schemas/contacts';
import type { EstadoDelegacion } from '../../../shared/schemas/delegations';
import type { ColorEtiqueta, TagRef } from '../../../shared/schemas/tags';

/* ------------------------------------------------------------------------------------------------
 * Etiquetas de negocio en español
 * ---------------------------------------------------------------------------------------------- */

export const ESTADO_CLIENTE_LABELS: Readonly<Record<EstadoCliente, string>> = {
  PENDIENTE_VALIDACION: 'Pendiente de validación',
  ACTIVO: 'Activo',
  BAJA_SOLICITADA: 'Baja solicitada',
  INACTIVO: 'Inactivo',
  BLOQUEADO: 'Bloqueado',
};

export const ROL_CONTACTO_LABELS: Readonly<Record<RolContacto, string>> = {
  FACTURACION: 'Facturación',
  ADMINISTRACION: 'Administración',
  COMERCIAL: 'Comercial',
  TECNICO: 'Técnico',
  OTRO: 'Otro',
};

export const IDIOMA_LABELS: Readonly<Record<IdiomaContacto, string>> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  pt: 'Portugués',
  it: 'Italiano',
};

export const ESTADO_DELEGACION_LABELS: Readonly<Record<EstadoDelegacion, string>> = {
  PROGRAMADA: 'Programada',
  VIGENTE: 'Vigente',
  EXPIRADA: 'Expirada',
  REVOCADA: 'Revocada',
};

/** Sugerencias ISO; los campos aceptan cualquier código válido escrito a mano (NFR-35). */
export const COMMON_COUNTRIES: ReadonlyArray<[string, string]> = [
  ['ES', 'España'],
  ['PT', 'Portugal'],
  ['FR', 'Francia'],
  ['DE', 'Alemania'],
  ['IT', 'Italia'],
  ['GB', 'Reino Unido'],
  ['IE', 'Irlanda'],
  ['NL', 'Países Bajos'],
  ['BE', 'Bélgica'],
  ['CH', 'Suiza'],
  ['US', 'Estados Unidos'],
  ['MX', 'México'],
];

export const COMMON_CURRENCIES: ReadonlyArray<[string, string]> = [
  ['EUR', 'Euro'],
  ['USD', 'Dólar estadounidense'],
  ['GBP', 'Libra esterlina'],
  ['CHF', 'Franco suizo'],
  ['MXN', 'Peso mexicano'],
];

/* ------------------------------------------------------------------------------------------------
 * Badges: el estado del cliente (semántico) se distingue visualmente de las etiquetas (pills) — RB-31
 * ---------------------------------------------------------------------------------------------- */

const ESTADO_STYLES: Readonly<Record<EstadoCliente, string>> = {
  PENDIENTE_VALIDACION: 'bg-amber-50 text-amber-800 ring-amber-300',
  ACTIVO: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  BAJA_SOLICITADA: 'bg-orange-50 text-orange-800 ring-orange-300',
  INACTIVO: 'bg-slate-100 text-slate-600 ring-slate-300',
  BLOQUEADO: 'bg-red-50 text-red-700 ring-red-300',
};

const ESTADO_DOT: Readonly<Record<EstadoCliente, string>> = {
  PENDIENTE_VALIDACION: 'bg-amber-500',
  ACTIVO: 'bg-emerald-500',
  BAJA_SOLICITADA: 'bg-orange-500',
  INACTIVO: 'bg-slate-400',
  BLOQUEADO: 'bg-red-500',
};

/** Estado del cliente: rectángulo con punto de color (nunca confundible con una etiqueta operativa). */
export function ClientStateBadge({ estado }: { estado: EstadoCliente }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADO_STYLES[estado]}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${ESTADO_DOT[estado]}`} />
      {ESTADO_CLIENTE_LABELS[estado]}
    </span>
  );
}

const TAG_STYLES: Readonly<Record<ColorEtiqueta, string>> = {
  slate: 'border-slate-300 text-slate-700',
  blue: 'border-blue-300 text-blue-700',
  emerald: 'border-emerald-300 text-emerald-700',
  amber: 'border-amber-300 text-amber-800',
  rose: 'border-rose-300 text-rose-700',
  violet: 'border-violet-300 text-violet-700',
  cyan: 'border-cyan-300 text-cyan-700',
};

export const TAG_SWATCH: Readonly<Record<ColorEtiqueta, string>> = {
  slate: 'bg-slate-400',
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
  cyan: 'bg-cyan-500',
};

/** Etiqueta operativa: pill con borde discontinuo y símbolo «#». */
export function TagPill({ tag, onRemove, removeDisabled }: { tag: TagRef; onRemove?: () => void; removeDisabled?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border border-dashed bg-white px-2 py-0.5 text-xs font-medium ${TAG_STYLES[tag.color]}`}>
      <span aria-hidden="true">#</span>
      {tag.nombre}
      {onRemove !== undefined && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removeDisabled}
          aria-label={`Quitar la etiqueta ${tag.nombre}`}
          className="-mr-1 ml-0.5 rounded-full px-1 leading-none hover:bg-slate-100 disabled:opacity-50"
        >
          ×
        </button>
      )}
    </span>
  );
}

export function DelegatedBadge({ accesoVia, long = false }: { accesoVia: AccesoVia; long?: boolean }) {
  if (accesoVia !== 'DELEGACION') return null;
  return (
    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200">
      {long ? 'Acceso por delegación temporal' : 'Delegado'}
    </span>
  );
}

const DELEGATION_STYLES: Readonly<Record<EstadoDelegacion, string>> = {
  PROGRAMADA: 'bg-sky-50 text-sky-700 ring-sky-200',
  VIGENTE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  EXPIRADA: 'bg-slate-100 text-slate-600 ring-slate-200',
  REVOCADA: 'bg-red-50 text-red-700 ring-red-200',
};

export function DelegationStateBadge({ estado }: { estado: EstadoDelegacion }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${DELEGATION_STYLES[estado]}`}>
      {ESTADO_DELEGACION_LABELS[estado]}
    </span>
  );
}

/** Botón estrella de favorito accesible (sin depender de `:hover`). */
export function FavoriteButton({ active, onToggle, disabled, label }: { active: boolean; onToggle: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={active}
      aria-label={active ? `Quitar ${label} de favoritos` : `Marcar ${label} como favorito`}
      className={`rounded-md p-1.5 text-lg leading-none transition-colors focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-50 ${
        active ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'
      }`}
    >
      {active ? '★' : '☆'}
    </button>
  );
}

/** Fecha de negocio `YYYY-MM-DD` en formato local legible (sin conversión horaria). */
export function formatBusinessDate(value: string): string {
  const [y, m, d] = value.split('-');
  return y && m && d ? `${d}/${m}/${y}` : value;
}

export function todayBusinessDate(): string {
  return new Date().toISOString().slice(0, 10);
}
