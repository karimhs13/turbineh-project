import { UnprocessableEntityError } from '../../shared/errors';
import type { EstadoCliente } from './client-state';

/** Reglas puras de contactos: RB-05 (único contacto de facturación) y RB-09 (consentimiento WhatsApp). */

export const RB05_MESSAGE = 'No se puede eliminar ni desactivar el único contacto de facturación activo de un cliente en estado ACTIVO.';
export const RB09_MESSAGE =
  'Para registrar el consentimiento de WhatsApp el contacto debe disponer de un teléfono válido en formato internacional (p. ej. +34600111222).';

export interface BillingContactImpact {
  clienteId: string;
  estadoCliente: EstadoCliente;
  /** Contactos de facturación activos antes de la operación. */
  countBefore: number;
  /** Contactos de facturación activos que quedarían tras la operación. */
  countAfter: number;
}

/** `true` si la operación dejaría a un cliente `ACTIVO` sin contactos de facturación activos. */
export function violatesBillingContactInvariant(impact: BillingContactImpact): boolean {
  return impact.estadoCliente === 'ACTIVO' && impact.countBefore > 0 && impact.countAfter === 0;
}

/**
 * RB-05: bloquea (`422`) cualquier operación que reduzca a 0 los contactos de facturación activos
 * de alguno de los clientes `ACTIVO` afectados. En otros estados la operación está permitida.
 */
export function assertBillingContactInvariant(impacts: BillingContactImpact | readonly BillingContactImpact[]): void {
  const list = Array.isArray(impacts) ? impacts : [impacts as BillingContactImpact];
  const affectedClientIds = list.filter(violatesBillingContactInvariant).map((i) => i.clienteId);
  if (affectedClientIds.length > 0) {
    throw new UnprocessableEntityError(RB05_MESSAGE, { details: { rule: 'RB-05', affectedClientIds } });
  }
}

/** RB-09: el consentimiento de WhatsApp exige teléfono E.164 válido. */
export function assertWhatsAppConsentAllowed(telefonoValido: boolean, consentimientoWhatsApp: boolean): void {
  if (consentimientoWhatsApp && !telefonoValido) {
    throw new UnprocessableEntityError(RB09_MESSAGE, { details: { rule: 'RB-09' } });
  }
}

/**
 * Resultado del cambio de consentimiento: al activarlo registra `fechaConsentimiento` (UTC) —o conserva
 * la existente si ya estaba activo—; al revocarlo la limpia.
 */
export function applyWhatsAppConsent(
  current: { consentimientoWhatsApp: boolean; fechaConsentimiento: string | null },
  requested: boolean,
  telefonoValido: boolean,
  nowIso: string,
): { consentimientoWhatsApp: boolean; fechaConsentimiento: string | null; changed: boolean } {
  assertWhatsAppConsentAllowed(telefonoValido, requested);
  if (!requested) {
    return { consentimientoWhatsApp: false, fechaConsentimiento: null, changed: current.consentimientoWhatsApp };
  }
  if (current.consentimientoWhatsApp) {
    return { consentimientoWhatsApp: true, fechaConsentimiento: current.fechaConsentimiento ?? nowIso, changed: false };
  }
  return { consentimientoWhatsApp: true, fechaConsentimiento: nowIso, changed: true };
}

/**
 * Regla anti-fuga de contactos compartidos: devuelve los clientes vinculados a la persona que quedan fuera
 * del alcance del actor. Si la lista no está vacía, un `LECTOR` no puede editar los datos globales.
 */
export function clientsOutsideScope(linkedClientIds: readonly string[], isAccessible: (clienteId: string) => boolean): string[] {
  return [...new Set(linkedClientIds)].filter((id) => !isAccessible(id));
}
