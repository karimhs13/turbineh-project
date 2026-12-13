import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { ConflictError, UnprocessableEntityError } from '../../shared/errors';

/**
 * Ciclo de vida de `Presupuesto` (FR-86, RB-34): BORRADOR → ENVIADO → ACEPTADO / RECHAZADO / CADUCADO,
 * validación de vigencia y regla de conversión única 1:1 a factura puntual. Funciones puras.
 */

export const ESTADOS_PRESUPUESTO = ['BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CADUCADO'] as const;
export type EstadoPresupuesto = (typeof ESTADOS_PRESUPUESTO)[number];

export type PresupuestoAccion = 'editar' | 'enviar' | 'aceptar' | 'rechazar' | 'caducar' | 'convertir';

export const TEXTO_MIN_LENGTH = 5;

/** Matriz exacta de operaciones legales por estado. */
export const PRESUPUESTO_OPERACIONES: Readonly<Record<EstadoPresupuesto, readonly PresupuestoAccion[]>> = {
  BORRADOR: ['editar', 'enviar', 'rechazar', 'caducar'],
  ENVIADO: ['aceptar', 'rechazar', 'caducar'],
  ACEPTADO: ['convertir'],
  RECHAZADO: [],
  CADUCADO: [],
};

const DESTINOS: Readonly<Partial<Record<PresupuestoAccion, EstadoPresupuesto>>> = {
  enviar: 'ENVIADO',
  aceptar: 'ACEPTADO',
  rechazar: 'RECHAZADO',
  caducar: 'CADUCADO',
};

const ACCION_LABELS: Readonly<Record<PresupuestoAccion, string>> = {
  editar: 'editar',
  enviar: 'enviar',
  aceptar: 'aceptar',
  rechazar: 'rechazar',
  caducar: 'marcar como caducado',
  convertir: 'convertir en factura',
};

export interface PresupuestoContext {
  estado: EstadoPresupuesto;
  fechaValidez: BusinessDate;
  /** Factura puntual ya generada desde este presupuesto (RB-34), si existe. */
  facturaConvertidaId: string | null;
}

/** `true` si sigue abierto (BORRADOR/ENVIADO) pero su fecha de validez ya pasó. */
export function isCaducadoPorFecha(p: Pick<PresupuestoContext, 'estado' | 'fechaValidez'>, today: BusinessDate): boolean {
  return (p.estado === 'BORRADOR' || p.estado === 'ENVIADO') && compareBusinessDates(p.fechaValidez, today) < 0;
}

/** Operaciones disponibles para la UI (oculta aceptar si ya caducó y convertir si ya se convirtió). */
export function operacionesPermitidasPresupuesto(p: PresupuestoContext, today: BusinessDate): PresupuestoAccion[] {
  return PRESUPUESTO_OPERACIONES[p.estado].filter((accion) => {
    if (accion === 'convertir') return p.facturaConvertidaId === null;
    if (accion === 'aceptar') return !isCaducadoPorFecha(p, today);
    return true;
  });
}

function invalid(estado: EstadoPresupuesto, accion: PresupuestoAccion): UnprocessableEntityError {
  return new UnprocessableEntityError(`No se puede ${ACCION_LABELS[accion]} un presupuesto en estado ${estado}.`, {
    details: { rule: 'QUOTE_STATE_TRANSITION', estado, accion, operacionesPermitidas: [...PRESUPUESTO_OPERACIONES[estado]] },
  });
}

/** Edición de cabecera y líneas: exclusiva de BORRADOR (RB-34). */
export function assertPresupuestoEditable(estado: EstadoPresupuesto): void {
  if (!PRESUPUESTO_OPERACIONES[estado].includes('editar')) throw invalid(estado, 'editar');
}

export interface PresupuestoChanges {
  estado: EstadoPresupuesto;
  fechaEnvio?: string;
  fechaResolucion?: string;
  resueltoPorUsuarioId?: string;
  evidenciaAceptacion?: string;
  motivoRechazo?: string;
}

export interface PresupuestoTransition {
  accion: PresupuestoAccion;
  from: EstadoPresupuesto;
  to: EstadoPresupuesto;
  cambios: PresupuestoChanges;
  motivo: string | null;
}

export interface PresupuestoTransitionCtx {
  today: BusinessDate;
  now: string;
  actorId: string;
  evidenciaAceptacion?: string | null | undefined;
  motivo?: string | null | undefined;
}

function requireText(value: string | null | undefined, message: string, rule: string): string {
  const text = (value ?? '').trim();
  if (text.length < TEXTO_MIN_LENGTH) throw new UnprocessableEntityError(message, { details: { rule } });
  return text;
}

/** Transición validada del presupuesto (enviar, aceptar, rechazar o caducar). */
export function transicionPresupuesto(
  p: Pick<PresupuestoContext, 'estado' | 'fechaValidez'>,
  accion: Exclude<PresupuestoAccion, 'editar' | 'convertir'>,
  ctx: PresupuestoTransitionCtx,
): PresupuestoTransition {
  const to = DESTINOS[accion];
  if (to === undefined || !PRESUPUESTO_OPERACIONES[p.estado].includes(accion)) throw invalid(p.estado, accion);

  if (accion === 'enviar') {
    return { accion, from: p.estado, to, cambios: { estado: to, fechaEnvio: ctx.now }, motivo: null };
  }
  if (accion === 'aceptar') {
    const evidencia = requireText(ctx.evidenciaAceptacion, 'Registre la evidencia de aceptación del cliente (mínimo 5 caracteres).', 'EVIDENCIA_REQUERIDA');
    if (compareBusinessDates(p.fechaValidez, ctx.today) < 0) {
      throw new UnprocessableEntityError(
        `El presupuesto caducó el ${p.fechaValidez}: no puede aceptarse fuera de su periodo de validez.`,
        { details: { rule: 'QUOTE_EXPIRED', fechaValidez: p.fechaValidez, today: ctx.today } },
      );
    }
    return {
      accion,
      from: p.estado,
      to,
      cambios: { estado: to, evidenciaAceptacion: evidencia, fechaResolucion: ctx.now, resueltoPorUsuarioId: ctx.actorId },
      motivo: evidencia,
    };
  }
  if (accion === 'rechazar') {
    const motivo = requireText(ctx.motivo, 'Indique el motivo del rechazo (mínimo 5 caracteres).', 'MOTIVO_REQUIRED');
    return {
      accion,
      from: p.estado,
      to,
      cambios: { estado: to, motivoRechazo: motivo, fechaResolucion: ctx.now, resueltoPorUsuarioId: ctx.actorId },
      motivo,
    };
  }
  return { accion, from: p.estado, to, cambios: { estado: to, fechaResolucion: ctx.now, resueltoPorUsuarioId: ctx.actorId }, motivo: null };
}

export const ALREADY_CONVERTED_MESSAGE = 'El presupuesto ya fue convertido en factura: la conversión es única (RB-34).';

/** RB-34: solo un presupuesto ACEPTADO y aún no convertido genera una factura puntual. */
export function assertConvertible(p: Pick<PresupuestoContext, 'estado' | 'facturaConvertidaId'>): void {
  if (p.facturaConvertidaId !== null) {
    throw new ConflictError(ALREADY_CONVERTED_MESSAGE, { details: { conflictType: 'QUOTE_ALREADY_CONVERTED', facturaId: p.facturaConvertidaId } });
  }
  if (p.estado !== 'ACEPTADO') {
    throw new UnprocessableEntityError('Solo un presupuesto ACEPTADO puede convertirse en factura puntual (FR-86, RB-34).', {
      details: { rule: 'RB-34', estado: p.estado },
    });
  }
}
