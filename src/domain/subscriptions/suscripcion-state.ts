import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import type { ClientBillingReadiness, EstadoCliente } from '../clients/client-state';
import type { Suscripcion } from './suscripcion';

/**
 * Patrón **State** — ciclo de vida de `Suscripcion` (FR-12, FR-31, FR-32, FR-44, FR-53, FR-54, RB-04, RB-06, RB-18, Q-02).
 *
 * Cada estado concreto decide qué transiciones admite y qué cambios produce; la entidad `Suscripcion`
 * delega en su estado actual y los servicios de aplicación nunca evalúan el estado con `if/switch`.
 */

export const ESTADOS_SUSCRIPCION = ['PENDIENTE', 'ACTIVA', 'SUSPENDIDA', 'CANCELADA', 'FINALIZADA'] as const;
export type EstadoSuscripcion = (typeof ESTADOS_SUSCRIPCION)[number];

export type SuscripcionAccion = 'activar' | 'pausar' | 'reanudar' | 'cancelar' | 'finalizar' | 'editar_condiciones' | 'proponer_ajuste';

export const MOTIVO_MIN_LENGTH = 5;

/** Información del cliente necesaria para la guarda RB-04 al activar o reanudar. */
export interface ClienteActivacionInfo {
  estado: EstadoCliente;
  readiness: Pick<ClientBillingReadiness, 'puedeFacturarRecurrente' | 'fiscalCompleto' | 'tieneContactoFacturacionActivo' | 'bloqueos'>;
}

export interface ActivarContext {
  today: BusinessDate;
  cliente: ClienteActivacionInfo;
  adelantarFechaInicio: boolean;
  motivo?: string | null | undefined;
}

export interface PausarContext {
  motivo: string;
  fechaPausaInicio: BusinessDate;
  fechaReactivacionPrevista: BusinessDate;
}

export interface ReanudarContext {
  today: BusinessDate;
  cliente: ClienteActivacionInfo;
  motivo?: string | null | undefined;
}

export interface CancelarContext {
  motivo: string;
  fechaBajaEfectiva: BusinessDate;
}

export interface FinalizarContext {
  motivo: string;
  fechaFin: BusinessDate;
}

/** Campos de `Suscripcion` que una transición puede modificar. */
export interface SuscripcionChanges {
  estado?: EstadoSuscripcion;
  fechaInicio?: BusinessDate;
  fechaFin?: BusinessDate | null;
  fechaBajaEfectiva?: BusinessDate | null;
  fechaPausaInicio?: BusinessDate | null;
  fechaReactivacionPrevista?: BusinessDate | null;
  motivoPausa?: string | null;
  avisoReactivacionEmitidoEn?: string | null;
  motivoEstado?: string | null;
  conservaRecobroPendiente?: boolean;
}

export interface SuscripcionTransitionOutcome {
  accion: SuscripcionAccion;
  from: EstadoSuscripcion;
  to: EstadoSuscripcion;
  cambios: SuscripcionChanges;
  /** `true` si la transición alteró `fechaInicio` y debe recalcularse el prorrateo inicial (FR-53). */
  recalcularProrrateo: boolean;
  motivo: string | null;
}

export interface ISuscripcionState {
  readonly codigo: EstadoSuscripcion;
  activar(suscripcion: Suscripcion, ctx: ActivarContext): SuscripcionTransitionOutcome;
  pausar(suscripcion: Suscripcion, ctx: PausarContext): SuscripcionTransitionOutcome;
  reanudar(suscripcion: Suscripcion, ctx: ReanudarContext): SuscripcionTransitionOutcome;
  cancelar(suscripcion: Suscripcion, ctx: CancelarContext): SuscripcionTransitionOutcome;
  finalizar(suscripcion: Suscripcion, ctx: FinalizarContext): SuscripcionTransitionOutcome;
  puedeEditarCondiciones(): boolean;
  puedeEditarFechaInicio(): boolean;
  puedeRecibirPropuestaAjuste(): boolean;
  esElegibleParaFacturacionRecurrente(suscripcion: Suscripcion, fechaContable: BusinessDate): boolean;
  operacionesPermitidas(): SuscripcionAccion[];
}

const ACCION_LABELS: Readonly<Record<SuscripcionAccion, string>> = {
  activar: 'activar',
  pausar: 'pausar',
  reanudar: 'reanudar',
  cancelar: 'cancelar',
  finalizar: 'finalizar',
  editar_condiciones: 'editar las condiciones de',
  proponer_ajuste: 'proponer un ajuste de tarifa sobre',
};

export function invalidTransition(estado: EstadoSuscripcion, accion: SuscripcionAccion, permitidas: readonly SuscripcionAccion[]): UnprocessableEntityError {
  return new UnprocessableEntityError(`No se puede ${ACCION_LABELS[accion]} una suscripción en estado ${estado}.`, {
    details: { rule: 'SUBSCRIPTION_STATE_TRANSITION', estado, accion, operacionesPermitidas: [...permitidas] },
  });
}

function requireMotivo(motivo: string | null | undefined, message: string): string {
  const value = (motivo ?? '').trim();
  if (value.length < MOTIVO_MIN_LENGTH) {
    throw new UnprocessableEntityError(message, { details: { rule: 'MOTIVO_REQUIRED' } });
  }
  return value;
}

function optionalMotivo(motivo: string | null | undefined): string | null {
  const value = (motivo ?? '').trim();
  return value.length > 0 ? value : null;
}

/** RB-04: activar o reanudar exige cliente `ACTIVO` con datos fiscales completos y contacto de facturación activo. */
function assertClienteFacturable(cliente: ClienteActivacionInfo): void {
  if (!cliente.readiness.puedeFacturarRecurrente) {
    throw new UnprocessableEntityError(
      'No se puede activar la suscripción: el cliente debe estar ACTIVO, con datos fiscales completos y al menos un contacto de facturación activo (RB-04).',
      {
        details: {
          rule: 'RB-04',
          estadoCliente: cliente.estado,
          fiscalCompleto: cliente.readiness.fiscalCompleto,
          tieneContactoFacturacionActivo: cliente.readiness.tieneContactoFacturacionActivo,
          bloqueos: [...cliente.readiness.bloqueos],
        },
      },
    );
  }
}

function assertNotBefore(fecha: BusinessDate, referencia: BusinessDate, message: string, rule: string): void {
  if (compareBusinessDates(fecha, referencia) < 0) {
    throw new UnprocessableEntityError(message, { details: { rule, fecha, referencia } });
  }
}

/** Base: por defecto toda transición es inválida (`422`); cada estado concreto sobrescribe las suyas. */
abstract class SuscripcionStateBase implements ISuscripcionState {
  abstract readonly codigo: EstadoSuscripcion;
  abstract operacionesPermitidas(): SuscripcionAccion[];

  protected reject(accion: SuscripcionAccion): never {
    throw invalidTransition(this.codigo, accion, this.operacionesPermitidas());
  }

  activar(_s: Suscripcion, _ctx: ActivarContext): SuscripcionTransitionOutcome {
    return this.reject('activar');
  }

  pausar(_s: Suscripcion, _ctx: PausarContext): SuscripcionTransitionOutcome {
    return this.reject('pausar');
  }

  reanudar(_s: Suscripcion, _ctx: ReanudarContext): SuscripcionTransitionOutcome {
    return this.reject('reanudar');
  }

  cancelar(_s: Suscripcion, _ctx: CancelarContext): SuscripcionTransitionOutcome {
    return this.reject('cancelar');
  }

  finalizar(_s: Suscripcion, _ctx: FinalizarContext): SuscripcionTransitionOutcome {
    return this.reject('finalizar');
  }

  puedeEditarCondiciones(): boolean {
    return this.operacionesPermitidas().includes('editar_condiciones');
  }

  puedeEditarFechaInicio(): boolean {
    return false;
  }

  puedeRecibirPropuestaAjuste(): boolean {
    return this.operacionesPermitidas().includes('proponer_ajuste');
  }

  esElegibleParaFacturacionRecurrente(_s: Suscripcion, _fechaContable: BusinessDate): boolean {
    return false;
  }

  /** Baja común a PENDIENTE, ACTIVA y SUSPENDIDA (RB-06, RB-18, Q-02): conserva el recobro de deuda previa. */
  protected baja(suscripcion: Suscripcion, ctx: CancelarContext, exigirFechaPosteriorAlInicio: boolean): SuscripcionTransitionOutcome {
    const motivo = requireMotivo(ctx.motivo, 'Indique un motivo de baja de al menos 5 caracteres.');
    if (exigirFechaPosteriorAlInicio) {
      assertNotBefore(
        ctx.fechaBajaEfectiva,
        suscripcion.fechaInicio,
        'La fecha de baja efectiva no puede ser anterior a la fecha de inicio de la suscripción.',
        'FECHA_BAJA',
      );
    }
    return {
      accion: 'cancelar',
      from: this.codigo,
      to: 'CANCELADA',
      cambios: {
        estado: 'CANCELADA',
        fechaBajaEfectiva: ctx.fechaBajaEfectiva,
        motivoEstado: motivo,
        conservaRecobroPendiente: true,
      },
      recalcularProrrateo: false,
      motivo,
    };
  }

  /** Finalización (estado terminal) desde ACTIVA o SUSPENDIDA; el rol Admin+ lo exige el Proxy. */
  protected terminar(suscripcion: Suscripcion, ctx: FinalizarContext): SuscripcionTransitionOutcome {
    const motivo = requireMotivo(ctx.motivo, 'Indique un motivo de finalización de al menos 5 caracteres.');
    assertNotBefore(ctx.fechaFin, suscripcion.fechaInicio, 'La fecha de fin no puede ser anterior a la fecha de inicio de la suscripción.', 'FECHA_FIN');
    return {
      accion: 'finalizar',
      from: this.codigo,
      to: 'FINALIZADA',
      cambios: { estado: 'FINALIZADA', fechaFin: ctx.fechaFin, motivoEstado: motivo },
      recalcularProrrateo: false,
      motivo,
    };
  }
}

/** Alta registrada sin facturación recurrente (carencia, activación futura o cliente pendiente, FR-53). */
export class PendienteSuscripcionState extends SuscripcionStateBase {
  readonly codigo = 'PENDIENTE' as const;

  operacionesPermitidas(): SuscripcionAccion[] {
    return ['activar', 'cancelar', 'editar_condiciones', 'proponer_ajuste'];
  }

  override puedeEditarFechaInicio(): boolean {
    return true;
  }

  override activar(suscripcion: Suscripcion, ctx: ActivarContext): SuscripcionTransitionOutcome {
    assertClienteFacturable(ctx.cliente);
    const cambios: SuscripcionChanges = { estado: 'ACTIVA', motivoEstado: optionalMotivo(ctx.motivo) };
    let recalcularProrrateo = false;
    if (compareBusinessDates(suscripcion.fechaInicio, ctx.today) > 0) {
      if (!ctx.adelantarFechaInicio) {
        throw new UnprocessableEntityError(
          `La suscripción tiene activación futura (${suscripcion.fechaInicio}): no puede activarse antes de su fecha de inicio salvo que se adelante explícitamente (FR-53).`,
          { details: { rule: 'FR-53', fechaInicio: suscripcion.fechaInicio, today: ctx.today } },
        );
      }
      cambios.fechaInicio = ctx.today;
      recalcularProrrateo = true;
    }
    return { accion: 'activar', from: this.codigo, to: 'ACTIVA', cambios, recalcularProrrateo, motivo: optionalMotivo(ctx.motivo) };
  }

  override cancelar(suscripcion: Suscripcion, ctx: CancelarContext): SuscripcionTransitionOutcome {
    return this.baja(suscripcion, ctx, false);
  }
}

/** Suscripción en vigor: genera mensualidades desde su fecha de inicio. */
export class ActivaSuscripcionState extends SuscripcionStateBase {
  readonly codigo = 'ACTIVA' as const;

  operacionesPermitidas(): SuscripcionAccion[] {
    return ['pausar', 'cancelar', 'finalizar', 'editar_condiciones', 'proponer_ajuste'];
  }

  override pausar(suscripcion: Suscripcion, ctx: PausarContext): SuscripcionTransitionOutcome {
    const motivo = requireMotivo(ctx.motivo, 'Indique un motivo de pausa de al menos 5 caracteres.');
    assertNotBefore(
      ctx.fechaPausaInicio,
      suscripcion.fechaInicio,
      'La fecha de inicio de la pausa no puede ser anterior a la fecha de inicio de la suscripción.',
      'FECHAS_PAUSA',
    );
    if (compareBusinessDates(ctx.fechaReactivacionPrevista, ctx.fechaPausaInicio) <= 0) {
      throw new UnprocessableEntityError('La fecha prevista de reactivación debe ser posterior a la fecha de inicio de la pausa.', {
        details: { rule: 'FECHAS_PAUSA' },
      });
    }
    return {
      accion: 'pausar',
      from: this.codigo,
      to: 'SUSPENDIDA',
      cambios: {
        estado: 'SUSPENDIDA',
        fechaPausaInicio: ctx.fechaPausaInicio,
        fechaReactivacionPrevista: ctx.fechaReactivacionPrevista,
        motivoPausa: motivo,
        avisoReactivacionEmitidoEn: null,
        motivoEstado: motivo,
      },
      recalcularProrrateo: false,
      motivo,
    };
  }

  override cancelar(suscripcion: Suscripcion, ctx: CancelarContext): SuscripcionTransitionOutcome {
    return this.baja(suscripcion, ctx, true);
  }

  override finalizar(suscripcion: Suscripcion, ctx: FinalizarContext): SuscripcionTransitionOutcome {
    return this.terminar(suscripcion, ctx);
  }

  override esElegibleParaFacturacionRecurrente(suscripcion: Suscripcion, fechaContable: BusinessDate): boolean {
    return compareBusinessDates(fechaContable, suscripcion.fechaInicio) >= 0;
  }
}

/** Pausa temporal (FR-54): nunca se reanuda implícitamente al alcanzar la fecha prevista. */
export class SuspendidaSuscripcionState extends SuscripcionStateBase {
  readonly codigo = 'SUSPENDIDA' as const;

  operacionesPermitidas(): SuscripcionAccion[] {
    return ['reanudar', 'cancelar', 'finalizar', 'editar_condiciones', 'proponer_ajuste'];
  }

  override reanudar(_suscripcion: Suscripcion, ctx: ReanudarContext): SuscripcionTransitionOutcome {
    assertClienteFacturable(ctx.cliente);
    const motivo = optionalMotivo(ctx.motivo);
    return {
      accion: 'reanudar',
      from: this.codigo,
      to: 'ACTIVA',
      cambios: {
        estado: 'ACTIVA',
        fechaPausaInicio: null,
        fechaReactivacionPrevista: null,
        motivoPausa: null,
        avisoReactivacionEmitidoEn: null,
        motivoEstado: motivo,
      },
      recalcularProrrateo: false,
      motivo,
    };
  }

  override cancelar(suscripcion: Suscripcion, ctx: CancelarContext): SuscripcionTransitionOutcome {
    return this.baja(suscripcion, ctx, true);
  }

  override finalizar(suscripcion: Suscripcion, ctx: FinalizarContext): SuscripcionTransitionOutcome {
    return this.terminar(suscripcion, ctx);
  }
}

/** Baja: no genera más mensualidades pero conserva el seguimiento de recobro pendiente (RB-06, RB-18). */
export class CanceladaSuscripcionState extends SuscripcionStateBase {
  readonly codigo = 'CANCELADA' as const;

  operacionesPermitidas(): SuscripcionAccion[] {
    return [];
  }
}

/** Estado terminal administrativo. */
export class FinalizadaSuscripcionState extends SuscripcionStateBase {
  readonly codigo = 'FINALIZADA' as const;

  operacionesPermitidas(): SuscripcionAccion[] {
    return [];
  }
}

const STATE_FACTORIES: Readonly<Record<EstadoSuscripcion, () => ISuscripcionState>> = {
  PENDIENTE: () => new PendienteSuscripcionState(),
  ACTIVA: () => new ActivaSuscripcionState(),
  SUSPENDIDA: () => new SuspendidaSuscripcionState(),
  CANCELADA: () => new CanceladaSuscripcionState(),
  FINALIZADA: () => new FinalizadaSuscripcionState(),
};

/** Factoría de estados a partir del valor persistido en D1. */
export function createSuscripcionState(estado: EstadoSuscripcion): ISuscripcionState {
  const factory = STATE_FACTORIES[estado];
  if (factory === undefined) throw new RangeError(`Estado de suscripción desconocido: ${String(estado)}`);
  return factory();
}
