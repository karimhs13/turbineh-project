import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import {
  createFacturaState,
  type AnularFacturaCtx,
  type AprobarFacturaCtx,
  type DevolverBorradorCtx,
  type EmitirFacturaCtx,
  type EstadoEntrega,
  type EstadoFactura,
  type FacturaAccion,
  type FacturaTransitionOutcome,
  type IFacturaState,
  type MarcarIncobrableCtx,
  type MarcarPagadaCtx,
  type MarcarRectificadaCtx,
  type MarcarVencidaCtx,
  type RechazarAprobacionCtx,
  type RevertirPagoCtx,
  type SolicitarAprobacionCtx,
} from './factura-state';

/** Datos de la factura relevantes para su ciclo de vida. */
export interface FacturaProps {
  id: string;
  estado: EstadoFactura;
  estadoEntrega: EstadoEntrega;
  numeroFactura: string | null;
  requiereAprobacion: boolean;
  fechaEmision: BusinessDate | null;
  fechaVencimiento: BusinessDate;
  importeTotalCents: number;
  saldoPendienteCents: number;
  motivoEstado: string | null;
  aprobacionSolicitadaPorUsuarioId: string | null;
  aprobadoPorUsuarioId?: string | null;
}

/** Resultado de un canal de entrega (preparado para SLICE-07: Email / WhatsApp simulados). */
export type ResultadoEntregaCanal = 'ENTREGADO' | 'FALLIDO' | 'PENDIENTE';

export type SimulacionEmision =
  | { ok: true }
  | { ok: false; codigo: 'APROBACION_REQUERIDA' | 'ESTADO_NO_EMITIBLE'; mensaje: string };

/**
 * Entidad de dominio `Factura` (contexto del patrón **State**). Encapsula su `IFacturaState` y delega en él
 * todas las operaciones del ciclo de vida. Tras una transición válida aplica los cambios y sustituye su estado;
 * ante una inválida (`422`) permanece intacta. El estado de entrega es independiente del estado contable (FR-50).
 */
export class Factura {
  private state: IFacturaState;
  private props: FacturaProps;

  constructor(props: FacturaProps) {
    this.props = { ...props, aprobadoPorUsuarioId: props.aprobadoPorUsuarioId ?? null };
    this.state = createFacturaState(props.estado);
  }

  get id(): string {
    return this.props.id;
  }

  get estado(): EstadoFactura {
    return this.state.codigo;
  }

  get estadoEntrega(): EstadoEntrega {
    return this.props.estadoEntrega;
  }

  get numeroFactura(): string | null {
    return this.props.numeroFactura;
  }

  get requiereAprobacion(): boolean {
    return this.props.requiereAprobacion;
  }

  get fechaVencimiento(): BusinessDate {
    return this.props.fechaVencimiento;
  }

  get importeTotalCents(): number {
    return this.props.importeTotalCents;
  }

  get saldoPendienteCents(): number {
    return this.props.saldoPendienteCents;
  }

  get aprobadoPorUsuarioId(): string | null {
    return this.props.aprobadoPorUsuarioId ?? null;
  }

  snapshot(): Readonly<FacturaProps> {
    return { ...this.props };
  }

  private apply(outcome: FacturaTransitionOutcome): FacturaTransitionOutcome {
    const { cambios } = outcome;
    this.props = {
      ...this.props,
      estado: outcome.to,
      ...(cambios.fechaEmision === undefined ? {} : { fechaEmision: cambios.fechaEmision }),
      ...(cambios.saldoPendienteCents === undefined ? {} : { saldoPendienteCents: cambios.saldoPendienteCents }),
      ...(cambios.motivoEstado === undefined ? {} : { motivoEstado: cambios.motivoEstado }),
      ...(cambios.aprobacionSolicitadaPorUsuarioId === undefined ? {} : { aprobacionSolicitadaPorUsuarioId: cambios.aprobacionSolicitadaPorUsuarioId }),
      ...(cambios.aprobadoPorUsuarioId === undefined ? {} : { aprobadoPorUsuarioId: cambios.aprobadoPorUsuarioId }),
    };
    this.state = createFacturaState(outcome.to);
    return outcome;
  }

  /* ----------------------------- Operaciones delegadas en el estado ----------------------------- */

  editar(): void {
    this.state.editar(this);
  }

  eliminar(): void {
    this.state.eliminar(this);
  }

  solicitarAprobacion(ctx: SolicitarAprobacionCtx): FacturaTransitionOutcome {
    return this.apply(this.state.solicitarAprobacion(this, ctx));
  }

  aprobar(ctx: AprobarFacturaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.aprobar(this, ctx));
  }

  rechazarAprobacion(ctx: RechazarAprobacionCtx): FacturaTransitionOutcome {
    return this.apply(this.state.rechazarAprobacion(this, ctx));
  }

  marcarListaParaEmitir(): FacturaTransitionOutcome {
    return this.apply(this.state.marcarListaParaEmitir(this));
  }

  devolverABorrador(ctx: DevolverBorradorCtx): FacturaTransitionOutcome {
    return this.apply(this.state.devolverABorrador(this, ctx));
  }

  emitir(ctx: EmitirFacturaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.emitir(this, ctx));
  }

  anular(ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.anular(this, ctx));
  }

  marcarVencida(ctx: MarcarVencidaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.marcarVencida(this, ctx));
  }

  marcarPagada(ctx: MarcarPagadaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.marcarPagada(this, ctx));
  }

  revertirPago(ctx: RevertirPagoCtx): FacturaTransitionOutcome {
    return this.apply(this.state.revertirPago(this, ctx));
  }

  marcarRectificada(ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    return this.apply(this.state.marcarRectificada(this, ctx));
  }

  marcarIncobrable(ctx: MarcarIncobrableCtx): FacturaTransitionOutcome {
    return this.apply(this.state.marcarIncobrable(this, ctx));
  }

  puedeEditar(): boolean {
    return this.state.puedeEditar();
  }

  esInmutable(): boolean {
    return this.state.esInmutable();
  }

  consumioSerie(): boolean {
    return this.state.consumioSerie();
  }

  operacionesPermitidas(): FacturaAccion[] {
    return this.state.operacionesPermitidas(this);
  }

  /** `true` si su vencimiento ya pasó y conserva saldo pendiente (base de EMITIDA → VENCIDA). */
  estaVencidaEn(today: BusinessDate): boolean {
    return compareBusinessDates(this.props.fechaVencimiento, today) < 0 && this.props.saldoPendienteCents > 0;
  }

  /**
   * Ejecuta la emisión sobre una **copia** para que la vista previa (FR-58) refleje exactamente las guardas del
   * patrón State (aprobación pendiente o estado no emitible) sin modificar la entidad real.
   */
  simularEmision(ctx: EmitirFacturaCtx): SimulacionEmision {
    const copia = new Factura(this.props);
    try {
      copia.emitir({ ...ctx, readiness: { puedeEmitir: true, bloqueos: [] } });
      return { ok: true };
    } catch (error) {
      if (!(error instanceof UnprocessableEntityError)) throw error;
      const rule = error.details?.['rule'];
      return { ok: false, codigo: rule === 'APPROVAL_REQUIRED' ? 'APROBACION_REQUERIDA' : 'ESTADO_NO_EMITIBLE', mensaje: error.message };
    }
  }

  /**
   * Recalcula el estado de entrega a partir de los resultados por canal (FR-50). Nunca altera el estado
   * contable: una factura puede estar EMITIDA con entrega PENDIENTE, PARCIAL o FALLIDA.
   */
  recalcularEstadoEntrega(resultados: readonly ResultadoEntregaCanal[] = []): EstadoEntrega {
    const entregados = resultados.filter((r) => r === 'ENTREGADO').length;
    const fallidos = resultados.filter((r) => r === 'FALLIDO').length;
    let estadoEntrega: EstadoEntrega = 'PENDIENTE';
    if (resultados.length > 0 && entregados === resultados.length) estadoEntrega = 'ENTREGADA';
    else if (entregados > 0) estadoEntrega = 'PARCIAL';
    else if (resultados.length > 0 && fallidos === resultados.length) estadoEntrega = 'FALLIDA';
    this.props = { ...this.props, estadoEntrega };
    return estadoEntrega;
  }
}
