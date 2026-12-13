import { UnprocessableEntityError } from '../../shared/errors';
import { createRol, PERMISOS, type PermisoCodigo, type RolNombre } from '../security/roles';
import { FISCAL_FIELD_LABELS, missingFiscalFields, type FiscalDataLike } from './fiscal-validation';

/** Ciclo de vida de `EstadoCliente` (FR-31, FR-32, RB-04, RB-05). */

export const ESTADOS_CLIENTE = ['PENDIENTE_VALIDACION', 'ACTIVO', 'BAJA_SOLICITADA', 'INACTIVO', 'BLOQUEADO'] as const;
export type EstadoCliente = (typeof ESTADOS_CLIENTE)[number];

export interface ClientStateTransitionRule {
  from: EstadoCliente;
  to: EstadoCliente;
  /** Exige `clients.update_all` (Administrador o superior). */
  requiresAdmin: boolean;
  /** Exige motivo de al menos 5 caracteres. */
  requiresMotivo: boolean;
  /** Exige datos fiscales completos + al menos un contacto de facturación activo. */
  requiresBillingReadiness: boolean;
}

const rule = (
  from: EstadoCliente,
  to: EstadoCliente,
  requiresAdmin: boolean,
  requiresMotivo: boolean,
  requiresBillingReadiness = false,
): ClientStateTransitionRule => ({ from, to, requiresAdmin, requiresMotivo, requiresBillingReadiness });

/** Matriz exacta de transiciones válidas (cualquier otra, incluida la auto-transición, es `422`). */
export const CLIENT_STATE_TRANSITIONS: readonly ClientStateTransitionRule[] = [
  rule('PENDIENTE_VALIDACION', 'ACTIVO', false, false, true),
  rule('PENDIENTE_VALIDACION', 'INACTIVO', true, true),
  rule('PENDIENTE_VALIDACION', 'BLOQUEADO', true, true),
  rule('ACTIVO', 'BAJA_SOLICITADA', false, true),
  rule('ACTIVO', 'BLOQUEADO', true, true),
  rule('ACTIVO', 'INACTIVO', true, true),
  rule('BAJA_SOLICITADA', 'ACTIVO', false, false, true),
  rule('BAJA_SOLICITADA', 'INACTIVO', true, true),
  rule('BAJA_SOLICITADA', 'BLOQUEADO', true, true),
  rule('BLOQUEADO', 'ACTIVO', true, true, true),
  rule('BLOQUEADO', 'PENDIENTE_VALIDACION', true, true),
  rule('BLOQUEADO', 'INACTIVO', true, true),
  rule('INACTIVO', 'PENDIENTE_VALIDACION', true, true),
  rule('INACTIVO', 'ACTIVO', true, true, true),
];

export const MOTIVO_MIN_LENGTH = 5;

export function getClientStateTransition(from: EstadoCliente, to: EstadoCliente): ClientStateTransitionRule | null {
  return CLIENT_STATE_TRANSITIONS.find((r) => r.from === from && r.to === to) ?? null;
}

/** Estados destino permitidos desde `from` (para la UI). */
export function allowedTargetStates(from: EstadoCliente): EstadoCliente[] {
  return CLIENT_STATE_TRANSITIONS.filter((r) => r.from === from).map((r) => r.to);
}

/**
 * Permiso necesario para ejecutar la transición: `clients.update_all` en las transiciones
 * administrativas, `clients.update` (cartera o delegación) en el resto. `null` si la transición no existe.
 */
export function requiredPermissionForTransition(from: EstadoCliente, to: EstadoCliente): PermisoCodigo | null {
  const found = getClientStateTransition(from, to);
  if (found === null) return null;
  return found.requiresAdmin ? PERMISOS.CLIENTS_UPDATE_ALL : PERMISOS.CLIENTS_UPDATE;
}

/** `true` si el rol dispone del permiso exigido por la transición (que además debe existir). */
export function canRoleExecuteTransition(rol: RolNombre, from: EstadoCliente, to: EstadoCliente): boolean {
  const permiso = requiredPermissionForTransition(from, to);
  return permiso !== null && createRol(rol).tienePermiso(permiso);
}

/* ------------------------------------------------------------------------------------------------
 * Preparación para facturar (FR-32, RB-04)
 * ---------------------------------------------------------------------------------------------- */

export interface ReadinessContact {
  rol: string;
  vinculoActivo: boolean;
  personaActiva: boolean;
  fechaAnonimizacion: string | null;
  email: string | null;
  telefonoValido: boolean;
  consentimientoWhatsApp: boolean;
}

export interface ClientBillingReadiness {
  puedeActivarse: boolean;
  puedeFacturarRecurrente: boolean;
  fiscalCompleto: boolean;
  tieneContactoFacturacionActivo: boolean;
  contactosFacturacionActivosCount: number;
  tieneEmailUtilizable: boolean;
  tieneWhatsAppUtilizable: boolean;
  bloqueos: string[];
  advertencias: string[];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Contacto de facturación activo (RB-05): vínculo `FACTURACION` activo y persona activa. */
export function isActiveBillingContact(contact: Pick<ReadinessContact, 'rol' | 'vinculoActivo' | 'personaActiva'>): boolean {
  return contact.rol === 'FACTURACION' && contact.vinculoActivo && contact.personaActiva;
}

export const READINESS_MESSAGES = {
  NO_BILLING_CONTACT: 'Falta al menos un contacto de facturación activo.',
  NOT_ACTIVE: 'Facturación recurrente bloqueada: el cliente no está en estado ACTIVO.',
  NO_EMAIL: 'Entrega pendiente: sin canal de correo electrónico utilizable.',
  WHATSAPP_INVALID_PHONE:
    'WhatsApp no utilizable: hay consentimiento registrado pero el teléfono no tiene un formato internacional válido.',
} as const;

/**
 * Evalúa por separado suficiencia fiscal, contacto de facturación activo y disponibilidad de los canales
 * Email y WhatsApp (teléfono E.164 válido + consentimiento). Preparado para SLICE-04/05/06.
 */
export function evaluateClientBillingReadiness(input: {
  estado: EstadoCliente;
  fiscal: FiscalDataLike | null;
  contactos: readonly ReadinessContact[];
}): ClientBillingReadiness {
  const missing = missingFiscalFields(input.fiscal);
  const fiscalCompleto = missing.length === 0;
  const billing = input.contactos.filter(isActiveBillingContact);
  const count = billing.length;
  const usable = billing.filter((c) => c.fechaAnonimizacion === null);
  const tieneEmailUtilizable = usable.some((c) => c.email !== null && EMAIL_PATTERN.test(c.email.trim()));
  const tieneWhatsAppUtilizable = usable.some((c) => c.telefonoValido && c.consentimientoWhatsApp);

  const bloqueos: string[] = [];
  if (!fiscalCompleto) {
    bloqueos.push(`Datos fiscales incompletos: falta ${missing.map((f) => FISCAL_FIELD_LABELS[f]).join(', ')}.`);
  }
  if (count === 0) bloqueos.push(READINESS_MESSAGES.NO_BILLING_CONTACT);
  const puedeActivarse = fiscalCompleto && count > 0;
  if (input.estado !== 'ACTIVO') bloqueos.push(READINESS_MESSAGES.NOT_ACTIVE);

  const advertencias: string[] = [];
  if (count > 0 && !tieneEmailUtilizable) advertencias.push(READINESS_MESSAGES.NO_EMAIL);
  if (!tieneWhatsAppUtilizable && usable.some((c) => c.consentimientoWhatsApp && !c.telefonoValido)) {
    advertencias.push(READINESS_MESSAGES.WHATSAPP_INVALID_PHONE);
  }

  return {
    puedeActivarse,
    puedeFacturarRecurrente: puedeActivarse && input.estado === 'ACTIVO',
    fiscalCompleto,
    tieneContactoFacturacionActivo: count > 0,
    contactosFacturacionActivosCount: count,
    tieneEmailUtilizable,
    tieneWhatsAppUtilizable,
    bloqueos,
    advertencias,
  };
}

/** Solo un cliente `ACTIVO` admite nueva facturación (RB-06). */
export function canEmitBillingForClientState(estado: EstadoCliente): boolean {
  return estado === 'ACTIVO';
}

/** La deuda pendiente puede gestionarse y cobrarse en cualquier estado (RB-06, RB-18). */
export function canCollectPendingDebtInState(_estado: EstadoCliente): boolean {
  return true;
}

/**
 * Valida una transición de estado (sin evaluar permisos, responsabilidad del Proxy):
 * existencia en la matriz, motivo obligatorio y guarda de preparación para activar.
 * Lanza `UnprocessableEntityError (422)` con detalles estructurados.
 */
export function assertClientStateTransition(input: {
  from: EstadoCliente;
  to: EstadoCliente;
  motivo: string | null | undefined;
  readiness: Pick<ClientBillingReadiness, 'fiscalCompleto' | 'tieneContactoFacturacionActivo' | 'bloqueos'>;
}): ClientStateTransitionRule {
  const found = getClientStateTransition(input.from, input.to);
  if (found === null) {
    throw new UnprocessableEntityError(
      input.from === input.to
        ? `El cliente ya se encuentra en estado ${input.to}.`
        : `La transición de ${input.from} a ${input.to} no está permitida.`,
      { details: { rule: 'CLIENT_STATE_TRANSITION', from: input.from, to: input.to, allowed: allowedTargetStates(input.from) } },
    );
  }
  if (found.requiresMotivo && (input.motivo ?? '').trim().length < MOTIVO_MIN_LENGTH) {
    throw new UnprocessableEntityError(`Indique un motivo de al menos ${MOTIVO_MIN_LENGTH} caracteres para este cambio de estado.`, {
      details: { rule: 'MOTIVO_REQUIRED', from: input.from, to: input.to },
    });
  }
  if (found.requiresBillingReadiness && !(input.readiness.fiscalCompleto && input.readiness.tieneContactoFacturacionActivo)) {
    throw new UnprocessableEntityError(
      'No se puede activar el cliente: necesita datos fiscales completos y al menos un contacto de facturación activo.',
      {
        details: {
          rule: 'RB-04',
          fiscalCompleto: input.readiness.fiscalCompleto,
          tieneContactoFacturacionActivo: input.readiness.tieneContactoFacturacionActivo,
          bloqueos: input.readiness.bloqueos.filter((b) => b !== READINESS_MESSAGES.NOT_ACTIVE),
        },
      },
    );
  }
  return found;
}
