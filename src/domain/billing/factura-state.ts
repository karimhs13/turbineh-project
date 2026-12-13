import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import type { EmissionBlockCode, EmissionIssue } from './fiscal-snapshot';
import type { Factura } from './factura';

/**
 * Patrón **State** — ciclo de vida completo de `Factura` (FR-49, FR-50, FR-51, RB-07, RB-12, RB-14, RB-15, RB-16, RB-22).
 *
 * Cada estado concreto decide por polimorfismo qué operaciones son legales y qué cambios producen; la entidad
 * `Factura` delega en su estado actual y ningún servicio de aplicación evalúa el estado con `if/switch`.
 * Cualquier transición no listada en la matriz lanza `422 UnprocessableEntityError`.
 */

export const ESTADOS_FACTURA = [
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'LISTA_PARA_EMITIR',
  'EMITIDA',
  'VENCIDA',
  'PAGADA',
  'ANULADA',
  'RECTIFICADA',
  'INCOBRABLE',
] as const;
export type EstadoFactura = (typeof ESTADOS_FACTURA)[number];

export const ESTADOS_ENTREGA = ['PENDIENTE', 'ENTREGADA', 'PARCIAL', 'FALLIDA'] as const;
export type EstadoEntrega = (typeof ESTADOS_ENTREGA)[number];

export type TipoFactura = 'RECURRENTE' | 'PUNTUAL' | 'MIGRADA';

export type FacturaAccion =
  | 'editar'
  | 'eliminar'
  | 'solicitar_aprobacion'
  | 'aprobar'
  | 'rechazar_aprobacion'
  | 'marcar_lista'
  | 'devolver_a_borrador'
  | 'emitir'
  | 'anular'
  | 'marcar_vencida'
  | 'marcar_pagada'
  | 'revertir_pago'
  | 'marcar_rectificada'
  | 'marcar_incobrable';

export const MOTIVO_MIN_LENGTH = 5;

export interface SolicitarAprobacionCtx {
  solicitanteId: string;
  motivo: string;
  now: string;
}

export interface AprobarFacturaCtx {
  aprobadorId: string;
  comentarios?: string | null | undefined;
  now: string;
}

export interface RechazarAprobacionCtx {
  aprobadorId: string;
  comentarios: string;
  now: string;
}

export interface DevolverBorradorCtx {
  motivo?: string | null | undefined;
}

export interface EmitirFacturaCtx {
  fechaEmision: BusinessDate;
  /** Requisitos independientes del estado (cliente, fiscalidad, líneas, fechas, serie, tasa, periodo). */
  readiness: { puedeEmitir: boolean; bloqueos: ReadonlyArray<EmissionIssue<EmissionBlockCode>> };
  emisorUsuarioId: string | null;
  now: string;
}

export interface AnularFacturaCtx {
  motivo: string;
}

export interface MarcarVencidaCtx {
  today: BusinessDate;
}

export interface MarcarPagadaCtx {
  /** Conciliación verificada que justifica el pago (SLICE-09). */
  conciliacionId: string | null;
  saldoPendienteTrasPagoCents: number;
}

export interface RevertirPagoCtx {
  conciliacionId: string;
  motivo: string;
  nuevoSaldoPendienteCents: number;
  today: BusinessDate;
}

export interface MarcarRectificadaCtx {
  rectificativaId: string | null;
}

export interface MarcarIncobrableCtx {
  expedienteIncobrableId: string | null;
  expedienteAprobado: boolean;
}

/** Campos de `Factura` que una transición puede modificar. */
export interface FacturaChanges {
  estado?: EstadoFactura;
  motivoEstado?: string | null;
  aprobacionSolicitadaPorUsuarioId?: string | null;
  aprobacionSolicitadaEn?: string | null;
  aprobacionMotivoSolicitud?: string | null;
  aprobadoPorUsuarioId?: string | null;
  aprobacionResueltaEn?: string | null;
  aprobacionComentarios?: string | null;
  fechaEmision?: BusinessDate | null;
  emitidaEn?: string | null;
  emitidaPorUsuarioId?: string | null;
  saldoPendienteCents?: number;
}

export interface FacturaTransitionOutcome {
  accion: FacturaAccion;
  from: EstadoFactura;
  to: EstadoFactura;
  cambios: FacturaChanges;
  motivo: string | null;
}

export interface IFacturaState {
  readonly codigo: EstadoFactura;
  editar(factura: Factura): void;
  eliminar(factura: Factura): void;
  solicitarAprobacion(factura: Factura, ctx: SolicitarAprobacionCtx): FacturaTransitionOutcome;
  aprobar(factura: Factura, ctx: AprobarFacturaCtx): FacturaTransitionOutcome;
  rechazarAprobacion(factura: Factura, ctx: RechazarAprobacionCtx): FacturaTransitionOutcome;
  marcarListaParaEmitir(factura: Factura): FacturaTransitionOutcome;
  devolverABorrador(factura: Factura, ctx: DevolverBorradorCtx): FacturaTransitionOutcome;
  emitir(factura: Factura, ctx: EmitirFacturaCtx): FacturaTransitionOutcome;
  anular(factura: Factura, ctx: AnularFacturaCtx): FacturaTransitionOutcome;
  marcarVencida(factura: Factura, ctx: MarcarVencidaCtx): FacturaTransitionOutcome;
  marcarPagada(factura: Factura, ctx: MarcarPagadaCtx): FacturaTransitionOutcome;
  revertirPago(factura: Factura, ctx: RevertirPagoCtx): FacturaTransitionOutcome;
  marcarRectificada(factura: Factura, ctx: MarcarRectificadaCtx): FacturaTransitionOutcome;
  marcarIncobrable(factura: Factura, ctx: MarcarIncobrableCtx): FacturaTransitionOutcome;
  puedeEditar(): boolean;
  esInmutable(): boolean;
  consumioSerie(): boolean;
  operacionesPermitidas(factura: Factura): FacturaAccion[];
}

const ACCION_LABELS: Readonly<Record<FacturaAccion, string>> = {
  editar: 'editar',
  eliminar: 'eliminar',
  solicitar_aprobacion: 'solicitar la aprobación de',
  aprobar: 'aprobar',
  rechazar_aprobacion: 'rechazar la aprobación de',
  marcar_lista: 'marcar como lista para emitir',
  devolver_a_borrador: 'devolver a borrador',
  emitir: 'emitir',
  anular: 'anular',
  marcar_vencida: 'marcar como vencida',
  marcar_pagada: 'marcar como pagada',
  revertir_pago: 'revertir el pago de',
  marcar_rectificada: 'marcar como rectificada',
  marcar_incobrable: 'declarar incobrable',
};

export const APPROVAL_REQUIRED_MESSAGE =
  'La factura requiere aprobación previa (importe elevado, descuento extraordinario o vencimiento modificado): solicite la aprobación antes de emitirla (FR-49, RB-16).';

export const IMMUTABLE_MESSAGE =
  'Documento emitido e inmutable: cualquier corrección legal requiere una factura rectificativa (RB-15).';

function stateError(estado: EstadoFactura, accion: FacturaAccion, permitidas: readonly FacturaAccion[], rule: string, message?: string) {
  return new UnprocessableEntityError(message ?? `No se puede ${ACCION_LABELS[accion]} una factura en estado ${estado}.`, {
    details: { rule, estado, accion, operacionesPermitidas: [...permitidas] },
  });
}

function requireText(value: string | null | undefined, message: string, rule = 'MOTIVO_REQUIRED'): string {
  const text = (value ?? '').trim();
  if (text.length < MOTIVO_MIN_LENGTH) {
    throw new UnprocessableEntityError(message, { details: { rule } });
  }
  return text;
}

function optionalText(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text.length > 0 ? text : null;
}

/** Base: por defecto toda operación es ilegal (`422`); cada estado concreto sobrescribe las suyas. */
abstract class FacturaStateBase implements IFacturaState {
  abstract readonly codigo: EstadoFactura;
  protected abstract acciones(): FacturaAccion[];

  operacionesPermitidas(_factura: Factura): FacturaAccion[] {
    return this.acciones();
  }

  puedeEditar(): boolean {
    return false;
  }

  esInmutable(): boolean {
    return true;
  }

  consumioSerie(): boolean {
    return false;
  }

  /** Rechazo uniforme; los estados emitidos usan las reglas RB-14 / RB-15 en las operaciones de edición. */
  protected reject(factura: Factura, accion: FacturaAccion): never {
    const permitidas = this.operacionesPermitidas(factura);
    if (this.consumioSerie() && (accion === 'editar' || accion === 'anular' || accion === 'devolver_a_borrador')) {
      throw stateError(this.codigo, accion, permitidas, 'RB-15', IMMUTABLE_MESSAGE);
    }
    if (this.consumioSerie() && accion === 'eliminar') {
      throw stateError(
        this.codigo,
        accion,
        permitidas,
        'RB-14',
        'Prohibida la eliminación física de una factura con número oficial (RB-14). Las correcciones se hacen con una factura rectificativa.',
      );
    }
    throw stateError(this.codigo, accion, permitidas, 'INVOICE_STATE_TRANSITION');
  }

  editar(factura: Factura): void {
    this.reject(factura, 'editar');
  }

  eliminar(factura: Factura): void {
    this.reject(factura, 'eliminar');
  }

  solicitarAprobacion(factura: Factura, _ctx: SolicitarAprobacionCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'solicitar_aprobacion');
  }

  aprobar(factura: Factura, _ctx: AprobarFacturaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'aprobar');
  }

  rechazarAprobacion(factura: Factura, _ctx: RechazarAprobacionCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'rechazar_aprobacion');
  }

  marcarListaParaEmitir(factura: Factura): FacturaTransitionOutcome {
    return this.reject(factura, 'marcar_lista');
  }

  devolverABorrador(factura: Factura, _ctx: DevolverBorradorCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'devolver_a_borrador');
  }

  emitir(factura: Factura, _ctx: EmitirFacturaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'emitir');
  }

  anular(factura: Factura, _ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'anular');
  }

  marcarVencida(factura: Factura, _ctx: MarcarVencidaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'marcar_vencida');
  }

  marcarPagada(factura: Factura, _ctx: MarcarPagadaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'marcar_pagada');
  }

  revertirPago(factura: Factura, _ctx: RevertirPagoCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'revertir_pago');
  }

  marcarRectificada(factura: Factura, _ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'marcar_rectificada');
  }

  marcarIncobrable(factura: Factura, _ctx: MarcarIncobrableCtx): FacturaTransitionOutcome {
    return this.reject(factura, 'marcar_incobrable');
  }

  /** Anulación pre-emisión: no consume serie y exige motivo (FR-50). */
  protected anularPreEmision(ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    const motivo = requireText(ctx.motivo, 'Indique el motivo de la anulación (mínimo 5 caracteres).');
    return { accion: 'anular', from: this.codigo, to: 'ANULADA', cambios: { estado: 'ANULADA', motivoEstado: motivo }, motivo };
  }

  /** Emisión común a BORRADOR y LISTA_PARA_EMITIR: guarda de requisitos (RB-04, FR-31) y congelación de fecha. */
  protected emitirConGuardas(factura: Factura, ctx: EmitirFacturaCtx): FacturaTransitionOutcome {
    if (!ctx.readiness.puedeEmitir) {
      throw new UnprocessableEntityError(
        `No se puede emitir la factura: ${ctx.readiness.bloqueos.map((b) => b.mensaje).join(' ')}`,
        {
          details: {
            rule: 'EMISSION_BLOCKED',
            bloqueos: ctx.readiness.bloqueos.map((b) => b.codigo),
            mensajes: ctx.readiness.bloqueos.map((b) => b.mensaje),
          },
        },
      );
    }
    return {
      accion: 'emitir',
      from: this.codigo,
      to: 'EMITIDA',
      cambios: {
        estado: 'EMITIDA',
        fechaEmision: ctx.fechaEmision,
        emitidaEn: ctx.now,
        emitidaPorUsuarioId: ctx.emisorUsuarioId,
        saldoPendienteCents: factura.importeTotalCents,
        motivoEstado: null,
      },
      motivo: null,
    };
  }

  /** Cobro verificado (RB-22, RB-24): nunca se marca PAGADA sin conciliación ni con saldo restante. */
  protected pagar(ctx: MarcarPagadaCtx): FacturaTransitionOutcome {
    if (ctx.conciliacionId === null || ctx.conciliacionId.trim() === '') {
      throw new UnprocessableEntityError('Una factura solo puede marcarse como PAGADA tras una conciliación de cobro verificada (RB-22).', {
        details: { rule: 'RB-22' },
      });
    }
    if (ctx.saldoPendienteTrasPagoCents !== 0) {
      throw new UnprocessableEntityError('El cobro conciliado no salda la factura: el saldo pendiente debe quedar en 0,00 (RB-24).', {
        details: { rule: 'RB-24', saldoPendienteTrasPagoCents: ctx.saldoPendienteTrasPagoCents },
      });
    }
    return {
      accion: 'marcar_pagada',
      from: this.codigo,
      to: 'PAGADA',
      cambios: { estado: 'PAGADA', saldoPendienteCents: 0 },
      motivo: `Conciliación ${ctx.conciliacionId}`,
    };
  }

  protected rectificar(ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    if (ctx.rectificativaId === null || ctx.rectificativaId.trim() === '') {
      throw new UnprocessableEntityError('Solo una factura rectificativa emitida puede marcar el documento como RECTIFICADO (RB-15).', {
        details: { rule: 'RB-15' },
      });
    }
    return {
      accion: 'marcar_rectificada',
      from: this.codigo,
      to: 'RECTIFICADA',
      cambios: { estado: 'RECTIFICADA' },
      motivo: `Rectificativa ${ctx.rectificativaId}`,
    };
  }

  protected declararIncobrable(ctx: MarcarIncobrableCtx): FacturaTransitionOutcome {
    if (ctx.expedienteIncobrableId === null || ctx.expedienteIncobrableId.trim() === '' || !ctx.expedienteAprobado) {
      throw new UnprocessableEntityError('Declarar incobrable exige un expediente de incobrable aprobado (RB-22, Q-07); nunca equivale a PAGADA.', {
        details: { rule: 'RB-22' },
      });
    }
    return {
      accion: 'marcar_incobrable',
      from: this.codigo,
      to: 'INCOBRABLE',
      cambios: { estado: 'INCOBRABLE' },
      motivo: `Expediente ${ctx.expedienteIncobrableId}`,
    };
  }
}

/** Pre-emisión editable: no consume serie. `marcar_lista` y `emitir` exigen que no requiera aprobación. */
export class BorradorState extends FacturaStateBase {
  readonly codigo = 'BORRADOR' as const;

  protected acciones(): FacturaAccion[] {
    return ['editar', 'eliminar', 'solicitar_aprobacion', 'marcar_lista', 'emitir', 'anular'];
  }

  override operacionesPermitidas(factura: Factura): FacturaAccion[] {
    const acciones = this.acciones();
    return factura.requiereAprobacion ? acciones.filter((a) => a !== 'marcar_lista' && a !== 'emitir') : acciones;
  }

  override puedeEditar(): boolean {
    return true;
  }

  override esInmutable(): boolean {
    return false;
  }

  override editar(_factura: Factura): void {
    // Edición permitida (la concurrencia optimista la garantiza la persistencia con `version`).
  }

  override eliminar(_factura: Factura): void {
    // Eliminación física permitida solo aquí: sin número oficial (RB-14).
  }

  override solicitarAprobacion(_factura: Factura, ctx: SolicitarAprobacionCtx): FacturaTransitionOutcome {
    const motivo = requireText(ctx.motivo, 'Indique el motivo de la solicitud de aprobación (mínimo 5 caracteres).');
    return {
      accion: 'solicitar_aprobacion',
      from: this.codigo,
      to: 'PENDIENTE_APROBACION',
      cambios: {
        estado: 'PENDIENTE_APROBACION',
        aprobacionSolicitadaPorUsuarioId: ctx.solicitanteId,
        aprobacionSolicitadaEn: ctx.now,
        aprobacionMotivoSolicitud: motivo,
        aprobadoPorUsuarioId: null,
        aprobacionResueltaEn: null,
        aprobacionComentarios: null,
        motivoEstado: null,
      },
      motivo,
    };
  }

  private assertNoRequiereAprobacion(factura: Factura, accion: FacturaAccion): void {
    if (factura.requiereAprobacion) {
      throw new UnprocessableEntityError(APPROVAL_REQUIRED_MESSAGE, {
        details: { rule: 'APPROVAL_REQUIRED', estado: this.codigo, accion, operacionesPermitidas: this.operacionesPermitidas(factura) },
      });
    }
  }

  override marcarListaParaEmitir(factura: Factura): FacturaTransitionOutcome {
    this.assertNoRequiereAprobacion(factura, 'marcar_lista');
    return { accion: 'marcar_lista', from: this.codigo, to: 'LISTA_PARA_EMITIR', cambios: { estado: 'LISTA_PARA_EMITIR', motivoEstado: null }, motivo: null };
  }

  override emitir(factura: Factura, ctx: EmitirFacturaCtx): FacturaTransitionOutcome {
    this.assertNoRequiereAprobacion(factura, 'emitir');
    return this.emitirConGuardas(factura, ctx);
  }

  override anular(_factura: Factura, ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    return this.anularPreEmision(ctx);
  }
}

/** Solicitud de aprobación en curso: edición bloqueada hasta devolverla a BORRADOR. */
export class PendienteAprobacionState extends FacturaStateBase {
  readonly codigo = 'PENDIENTE_APROBACION' as const;

  protected acciones(): FacturaAccion[] {
    return ['aprobar', 'rechazar_aprobacion', 'anular'];
  }

  override esInmutable(): boolean {
    return false;
  }

  override aprobar(_factura: Factura, ctx: AprobarFacturaCtx): FacturaTransitionOutcome {
    const comentarios = optionalText(ctx.comentarios);
    return {
      accion: 'aprobar',
      from: this.codigo,
      to: 'LISTA_PARA_EMITIR',
      cambios: {
        estado: 'LISTA_PARA_EMITIR',
        aprobadoPorUsuarioId: ctx.aprobadorId,
        aprobacionResueltaEn: ctx.now,
        aprobacionComentarios: comentarios,
        motivoEstado: null,
      },
      motivo: comentarios,
    };
  }

  override rechazarAprobacion(_factura: Factura, ctx: RechazarAprobacionCtx): FacturaTransitionOutcome {
    const comentarios = requireText(
      ctx.comentarios,
      'Explique el motivo del rechazo para que el solicitante pueda corregirlo (mínimo 5 caracteres).',
    );
    return {
      accion: 'rechazar_aprobacion',
      from: this.codigo,
      to: 'BORRADOR',
      cambios: {
        estado: 'BORRADOR',
        aprobadoPorUsuarioId: null,
        aprobacionResueltaEn: ctx.now,
        aprobacionComentarios: comentarios,
        motivoEstado: `Aprobación rechazada: ${comentarios}`,
      },
      motivo: comentarios,
    };
  }

  override anular(_factura: Factura, ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    return this.anularPreEmision(ctx);
  }
}

/** Aprobada (o sin necesidad de aprobación) y pendiente únicamente de la emisión irreversible. */
export class ListaParaEmitirState extends FacturaStateBase {
  readonly codigo = 'LISTA_PARA_EMITIR' as const;

  protected acciones(): FacturaAccion[] {
    return ['emitir', 'devolver_a_borrador', 'anular'];
  }

  override operacionesPermitidas(factura: Factura): FacturaAccion[] {
    const acciones = this.acciones();
    return factura.requiereAprobacion && factura.aprobadoPorUsuarioId === null ? acciones.filter((a) => a !== 'emitir') : acciones;
  }

  override esInmutable(): boolean {
    return false;
  }

  override emitir(factura: Factura, ctx: EmitirFacturaCtx): FacturaTransitionOutcome {
    // Si una nueva tasa de cambio elevó el importe en moneda base por encima del umbral tras marcarla lista sin aprobación,
    // vuelve a exigir la aprobación de un Administrador (FR-49, RB-16).
    if (factura.requiereAprobacion && factura.aprobadoPorUsuarioId === null) {
      throw new UnprocessableEntityError(APPROVAL_REQUIRED_MESSAGE, {
        details: { rule: 'APPROVAL_REQUIRED', estado: this.codigo, accion: 'emitir', operacionesPermitidas: this.operacionesPermitidas(factura) },
      });
    }
    return this.emitirConGuardas(factura, ctx);
  }

  override devolverABorrador(_factura: Factura, ctx: DevolverBorradorCtx): FacturaTransitionOutcome {
    const motivo = optionalText(ctx.motivo);
    return {
      accion: 'devolver_a_borrador',
      from: this.codigo,
      to: 'BORRADOR',
      // La aprobación previa deja de ser válida: cualquier edición posterior se reevalúa (RB-16).
      cambios: { estado: 'BORRADOR', aprobadoPorUsuarioId: null, aprobacionResueltaEn: null, motivoEstado: motivo },
      motivo,
    };
  }

  override anular(_factura: Factura, ctx: AnularFacturaCtx): FacturaTransitionOutcome {
    return this.anularPreEmision(ctx);
  }
}

/** Emitida con número oficial: legalmente inmutable (RB-14, RB-15). */
export class EmitidaState extends FacturaStateBase {
  readonly codigo = 'EMITIDA' as const;

  protected acciones(): FacturaAccion[] {
    return ['marcar_vencida', 'marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'];
  }

  override consumioSerie(): boolean {
    return true;
  }

  override marcarVencida(factura: Factura, ctx: MarcarVencidaCtx): FacturaTransitionOutcome {
    if (compareBusinessDates(factura.fechaVencimiento, ctx.today) >= 0) {
      throw new UnprocessableEntityError(
        `La factura aún no ha vencido: su fecha de vencimiento (${factura.fechaVencimiento}) no es anterior a hoy (${ctx.today}).`,
        { details: { rule: 'NOT_OVERDUE', fechaVencimiento: factura.fechaVencimiento, today: ctx.today } },
      );
    }
    if (factura.saldoPendienteCents <= 0) {
      throw new UnprocessableEntityError('La factura no tiene saldo pendiente: no puede marcarse como vencida.', {
        details: { rule: 'NO_PENDING_BALANCE' },
      });
    }
    return {
      accion: 'marcar_vencida',
      from: this.codigo,
      to: 'VENCIDA',
      cambios: { estado: 'VENCIDA' },
      motivo: `Vencimiento ${factura.fechaVencimiento} superado con saldo pendiente`,
    };
  }

  override marcarPagada(_factura: Factura, ctx: MarcarPagadaCtx): FacturaTransitionOutcome {
    return this.pagar(ctx);
  }

  override marcarRectificada(_factura: Factura, ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    return this.rectificar(ctx);
  }

  override marcarIncobrable(_factura: Factura, ctx: MarcarIncobrableCtx): FacturaTransitionOutcome {
    return this.declararIncobrable(ctx);
  }
}

/** Vencida con saldo pendiente: mismas guardas estrictas que EMITIDA. */
export class VencidaState extends FacturaStateBase {
  readonly codigo = 'VENCIDA' as const;

  protected acciones(): FacturaAccion[] {
    return ['marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'];
  }

  override consumioSerie(): boolean {
    return true;
  }

  override marcarPagada(_factura: Factura, ctx: MarcarPagadaCtx): FacturaTransitionOutcome {
    return this.pagar(ctx);
  }

  override marcarRectificada(_factura: Factura, ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    return this.rectificar(ctx);
  }

  override marcarIncobrable(_factura: Factura, ctx: MarcarIncobrableCtx): FacturaTransitionOutcome {
    return this.declararIncobrable(ctx);
  }
}

/** Cobrada: admite rectificación legal (SLICE-06) y reversión auditada de pago (SLICE-09, NFR-39). */
export class PagadaState extends FacturaStateBase {
  readonly codigo = 'PAGADA' as const;

  protected acciones(): FacturaAccion[] {
    return ['marcar_rectificada', 'revertir_pago'];
  }

  override consumioSerie(): boolean {
    return true;
  }

  override marcarRectificada(_factura: Factura, ctx: MarcarRectificadaCtx): FacturaTransitionOutcome {
    return this.rectificar(ctx);
  }

  override revertirPago(factura: Factura, ctx: RevertirPagoCtx): FacturaTransitionOutcome {
    if (ctx.conciliacionId.trim().length === 0) {
      throw new UnprocessableEntityError('Debe indicar la conciliación revertida para reabrir el saldo de la factura (NFR-39).', {
        details: { rule: 'RECONCILIATION_REQUIRED' },
      });
    }
    const motivo = requireText(
      ctx.motivo,
      'Debe indicar el motivo de la reversión del pago (mínimo 5 caracteres, NFR-39).',
    );
    if (!Number.isSafeInteger(ctx.nuevoSaldoPendienteCents) || ctx.nuevoSaldoPendienteCents <= 0 || ctx.nuevoSaldoPendienteCents > factura.importeTotalCents) {
      throw new UnprocessableEntityError(
        'El saldo pendiente tras revertir el pago debe ser un entero en céntimos mayor que 0 y no superior al importe total de la factura.',
        {
          details: {
            rule: 'INVALID_REVERTED_BALANCE',
            nuevoSaldoPendienteCents: ctx.nuevoSaldoPendienteCents,
            importeTotalCents: factura.importeTotalCents,
          },
        },
      );
    }
    const to: EstadoFactura = compareBusinessDates(factura.fechaVencimiento, ctx.today) < 0 ? 'VENCIDA' : 'EMITIDA';
    return {
      accion: 'revertir_pago',
      from: 'PAGADA',
      to,
      cambios: {
        estado: to,
        saldoPendienteCents: ctx.nuevoSaldoPendienteCents,
        motivoEstado: null,
      },
      motivo,
    };
  }
}

/** Terminal pre-emisión: nunca consumió serie. */
export class AnuladaState extends FacturaStateBase {
  readonly codigo = 'ANULADA' as const;

  protected acciones(): FacturaAccion[] {
    return [];
  }
}

/** Terminal: corregida por una factura rectificativa. */
export class RectificadaState extends FacturaStateBase {
  readonly codigo = 'RECTIFICADA' as const;

  protected acciones(): FacturaAccion[] {
    return [];
  }

  override consumioSerie(): boolean {
    return true;
  }
}

/** Terminal: expediente de incobrable aprobado (nunca se confunde con PAGADA, RB-22 / Q-07). */
export class IncobrableState extends FacturaStateBase {
  readonly codigo = 'INCOBRABLE' as const;

  protected acciones(): FacturaAccion[] {
    return [];
  }

  override consumioSerie(): boolean {
    return true;
  }
}

const STATE_FACTORIES: Readonly<Record<EstadoFactura, () => IFacturaState>> = {
  BORRADOR: () => new BorradorState(),
  PENDIENTE_APROBACION: () => new PendienteAprobacionState(),
  LISTA_PARA_EMITIR: () => new ListaParaEmitirState(),
  EMITIDA: () => new EmitidaState(),
  VENCIDA: () => new VencidaState(),
  PAGADA: () => new PagadaState(),
  ANULADA: () => new AnuladaState(),
  RECTIFICADA: () => new RectificadaState(),
  INCOBRABLE: () => new IncobrableState(),
};

/** Factoría de estados a partir del valor persistido en D1. */
export function createFacturaState(estado: EstadoFactura): IFacturaState {
  const factory = STATE_FACTORIES[estado];
  if (factory === undefined) throw new RangeError(`Estado de factura desconocido: ${String(estado)}`);
  return factory();
}
