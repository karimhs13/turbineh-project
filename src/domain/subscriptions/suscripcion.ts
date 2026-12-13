import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import type { EstadoCliente } from '../clients/client-state';
import {
  createSuscripcionState,
  invalidTransition,
  type ActivarContext,
  type CancelarContext,
  type EstadoSuscripcion,
  type FinalizarContext,
  type ISuscripcionState,
  type PausarContext,
  type ReanudarContext,
  type SuscripcionAccion,
  type SuscripcionTransitionOutcome,
} from './suscripcion-state';

/** Datos de la suscripción relevantes para su ciclo de vida. */
export interface SuscripcionProps {
  id: string;
  estado: EstadoSuscripcion;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate | null;
  fechaBajaEfectiva: BusinessDate | null;
  fechaPausaInicio: BusinessDate | null;
  fechaReactivacionPrevista: BusinessDate | null;
  motivoPausa: string | null;
  avisoReactivacionEmitidoEn: string | null;
  motivoEstado: string | null;
  conservaRecobroPendiente: boolean;
}

/**
 * Entidad de dominio `Suscripcion` (contexto del patrón **State**). Encapsula su `ISuscripcionState`
 * y delega en él todas las transiciones, permisos de edición y la elegibilidad de facturación recurrente.
 * Tras una transición válida aplica los cambios y sustituye su estado; ante una inválida no se modifica.
 */
export class Suscripcion {
  private state: ISuscripcionState;
  private props: SuscripcionProps;

  constructor(props: SuscripcionProps) {
    this.props = { ...props };
    this.state = createSuscripcionState(props.estado);
  }

  get id(): string {
    return this.props.id;
  }

  get estado(): EstadoSuscripcion {
    return this.state.codigo;
  }

  get fechaInicio(): BusinessDate {
    return this.props.fechaInicio;
  }

  get fechaReactivacionPrevista(): BusinessDate | null {
    return this.props.fechaReactivacionPrevista;
  }

  get avisoReactivacionEmitidoEn(): string | null {
    return this.props.avisoReactivacionEmitidoEn;
  }

  get conservaRecobroPendiente(): boolean {
    return this.props.conservaRecobroPendiente;
  }

  snapshot(): Readonly<SuscripcionProps> {
    return { ...this.props };
  }

  private apply(outcome: SuscripcionTransitionOutcome): SuscripcionTransitionOutcome {
    this.props = { ...this.props, ...outcome.cambios, estado: outcome.to };
    this.state = createSuscripcionState(outcome.to);
    return outcome;
  }

  activar(ctx: ActivarContext): SuscripcionTransitionOutcome {
    return this.apply(this.state.activar(this, ctx));
  }

  pausar(ctx: PausarContext): SuscripcionTransitionOutcome {
    return this.apply(this.state.pausar(this, ctx));
  }

  reanudar(ctx: ReanudarContext): SuscripcionTransitionOutcome {
    return this.apply(this.state.reanudar(this, ctx));
  }

  cancelar(ctx: CancelarContext): SuscripcionTransitionOutcome {
    return this.apply(this.state.cancelar(this, ctx));
  }

  finalizar(ctx: FinalizarContext): SuscripcionTransitionOutcome {
    return this.apply(this.state.finalizar(this, ctx));
  }

  /** `422` si el estado no admite editar condiciones (o la fecha de inicio/estrategia, solo en PENDIENTE). */
  assertPuedeEditar(options: { cambiaFechaInicio: boolean }): void {
    if (!this.state.puedeEditarCondiciones()) {
      throw invalidTransition(this.estado, 'editar_condiciones', this.operacionesPermitidas());
    }
    if (options.cambiaFechaInicio && !this.state.puedeEditarFechaInicio()) {
      throw fechaInicioNoEditable(this.estado);
    }
  }

  puedeEditarFechaInicio(): boolean {
    return this.state.puedeEditarFechaInicio();
  }

  /** `422` si el estado no admite nuevas propuestas de ajuste de tarifa. */
  assertPuedeRecibirPropuestaAjuste(): void {
    if (!this.state.puedeRecibirPropuestaAjuste()) {
      throw invalidTransition(this.estado, 'proponer_ajuste', this.operacionesPermitidas());
    }
  }

  esElegibleParaFacturacionRecurrente(fechaContable: BusinessDate): boolean {
    return this.state.esElegibleParaFacturacionRecurrente(this, fechaContable);
  }

  /** FR-54: pausa con fecha prevista de reactivación alcanzada, pendiente de acción explícita. */
  tieneReactivacionPendiente(today: BusinessDate): boolean {
    return (
      this.estado === 'SUSPENDIDA' &&
      this.props.fechaReactivacionPrevista !== null &&
      compareBusinessDates(this.props.fechaReactivacionPrevista, today) <= 0
    );
  }

  /** FR-53: pendiente con fecha de inicio aún futura (carencia). */
  tieneActivacionFutura(today: BusinessDate): boolean {
    return this.estado === 'PENDIENTE' && compareBusinessDates(this.props.fechaInicio, today) > 0;
  }

  operacionesPermitidas(): SuscripcionAccion[] {
    return this.state.operacionesPermitidas();
  }
}

function fechaInicioNoEditable(estado: EstadoSuscripcion): UnprocessableEntityError {
  return new UnprocessableEntityError(
    `La fecha de inicio y la estrategia de prorrateo solo pueden modificarse mientras la suscripción está PENDIENTE (estado actual: ${estado}).`,
    { details: { rule: 'FECHA_INICIO_NO_EDITABLE', estado } },
  );
}

/** FR-31 / FR-53: solo un cliente `ACTIVO` o `PENDIENTE_VALIDACION` admite nuevas suscripciones. */
export const ESTADOS_CLIENTE_ADMITEN_ALTA: readonly EstadoCliente[] = ['ACTIVO', 'PENDIENTE_VALIDACION'];

export function assertClientePermiteAltaSuscripcion(estado: EstadoCliente): void {
  if (!ESTADOS_CLIENTE_ADMITEN_ALTA.includes(estado)) {
    throw new UnprocessableEntityError(
      `No se pueden crear suscripciones para un cliente en estado ${estado}: solo se admiten clientes ACTIVO o PENDIENTE_VALIDACION (FR-31).`,
      { details: { rule: 'FR-31', estadoCliente: estado } },
    );
  }
}
