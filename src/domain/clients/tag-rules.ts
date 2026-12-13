import { UnprocessableEntityError } from '../../shared/errors';

/** Etiquetas operativas independientes de los estados contables o de cliente (FR-82, RB-31). */

export const RB31_MESSAGE = 'El nombre de la etiqueta operativa no puede coincidir con un estado contable o de cliente.';

/** `" Pendiente-validación "` → `"PENDIENTE_VALIDACION"`. */
export function normalizeTagName(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

export const RESERVED_ACCOUNTING_STATE_NAMES: ReadonlySet<string> = new Set([
  'PENDIENTE_VALIDACION',
  'ACTIVO',
  'BAJA_SOLICITADA',
  'INACTIVO',
  'BLOQUEADO',
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'LISTA_PARA_EMITIR',
  'EMITIDA',
  'VENCIDA',
  'PAGADA',
  'ANULADA',
  'RECTIFICADA',
  'INCOBRABLE',
  'MIGRADA',
  'PENDIENTE',
  'ENTREGADA',
  'PARCIAL',
  'FALLIDA',
]);

export function isReservedTagName(nombre: string): boolean {
  return RESERVED_ACCOUNTING_STATE_NAMES.has(normalizeTagName(nombre));
}

/** Valida el nombre (RB-31 → `422`) y devuelve su forma normalizada para la unicidad en D1. */
export function validateTagName(nombre: string): string {
  const normalized = normalizeTagName(nombre);
  if (RESERVED_ACCOUNTING_STATE_NAMES.has(normalized)) {
    throw new UnprocessableEntityError(RB31_MESSAGE, { details: { rule: 'RB-31' } });
  }
  return normalized;
}
