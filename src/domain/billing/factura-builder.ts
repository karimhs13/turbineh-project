import { addDaysBusinessDate, compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import { convertCentsWithRateMicros, IDENTITY_RATE, rateMicros, type Cents, type RateMicros } from '../../shared/money';
import { DEFAULT_APPROVAL_THRESHOLDS, evaluateInvoiceApprovalRequirement, type ApprovalThresholds } from './approval-rules';
import type { TipoFactura } from './factura-state';
import { calculateDocument, type CalculatedLine, type DocumentTotals, type LineInput } from './line-calculator';

/**
 * Patrón **Builder** — ensambla paso a paso una `Factura` en BORRADOR consistente (FR-05, FR-23, FR-29, FR-30,
 * FR-49, FR-86, RB-16, RB-21): cliente y plazo pactado, líneas calculadas al céntimo, categoría, centro de coste,
 * divisa y conversión histórica, vencimiento por defecto o personalizado, trazabilidad de origen y evaluación
 * de aprobación. `build()` verifica todas las invariantes antes de persistir.
 */

export interface BuiltFacturaDraft {
  readonly clienteId: string;
  readonly suscripcionId: string | null;
  readonly presupuestoOrigenId: string | null;
  readonly tipo: TipoFactura;
  readonly estado: 'BORRADOR';
  readonly estadoEntrega: 'PENDIENTE';
  readonly divisa: string;
  readonly fechaEmisionPrevista: BusinessDate;
  readonly fechaVencimiento: BusinessDate;
  readonly fechaVencimientoPersonalizada: boolean;
  readonly periodoFacturado: BusinessDate | null;
  readonly categoriaFacturaId: string | null;
  readonly categoriaNombreSnapshot: string | null;
  readonly centroCosteId: string | null;
  readonly centroCosteNombreSnapshot: string | null;
  readonly lineas: readonly CalculatedLine[];
  readonly totals: DocumentTotals;
  readonly monedaBaseSnapshot: string;
  readonly tasaCambioHistoricaId: string | null;
  readonly tasaCambioMicrosSnapshot: RateMicros | null;
  readonly importeTotalMonedaBaseCents: Cents | null;
  readonly requiereAprobacion: boolean;
  readonly motivosAprobacion: readonly string[];
  readonly notas: string | null;
}

export interface CentroCosteRef {
  id: string;
  clienteId: string;
  nombre: string;
  activo: boolean;
}

/** FR-23: un centro de coste asociado a un documento debe estar activo y pertenecer exactamente al mismo cliente. */
export function assertCentroCosteAsignable(centroCoste: CentroCosteRef | null, clienteId: string): void {
  if (centroCoste === null) return;
  if (centroCoste.clienteId !== clienteId) {
    throw builderError('El centro de coste seleccionado pertenece a otro cliente (FR-23).', 'CENTRO_COSTE_OTRO_CLIENTE', {
      centroCosteId: centroCoste.id,
    });
  }
  if (!centroCoste.activo) {
    throw builderError('El centro de coste seleccionado está desactivado (FR-23).', 'CENTRO_COSTE_INACTIVO', { centroCosteId: centroCoste.id });
  }
}

function builderError(message: string, rule: string, extra: Record<string, unknown> = {}): UnprocessableEntityError {
  return new UnprocessableEntityError(message, { details: { rule, ...extra } });
}

export class FacturaBuilder {
  private clienteId: string | null = null;
  private condicionesPagoDiasCliente: number | null = null;
  private plazoDefectoEmisorDias = 30;
  private tipo: TipoFactura = 'PUNTUAL';
  private presupuestoOrigenId: string | null = null;
  private suscripcionId: string | null = null;
  private categoria: { id: string; nombre: string } | null = null;
  private centroCoste: CentroCosteRef | null = null;
  private divisa: string | null = null;
  private monedaBase = 'EUR';
  private tasa: { id: string; tasaMicros: RateMicros } | null = null;
  private fechas: { fechaEmisionPrevista: BusinessDate; fechaVencimiento: BusinessDate | null; periodoFacturado: BusinessDate | null } | null = null;
  private readonly lineas: LineInput[] = [];
  private notas: string | null = null;
  private thresholds: ApprovalThresholds = DEFAULT_APPROVAL_THRESHOLDS;

  forClient(clienteId: string, condicionesPagoDiasCliente: number | null, plazoDefectoEmisorDias: number): this {
    this.clienteId = clienteId;
    this.condicionesPagoDiasCliente = condicionesPagoDiasCliente;
    this.plazoDefectoEmisorDias = plazoDefectoEmisorDias;
    return this;
  }

  ofType(tipo: TipoFactura): this {
    this.tipo = tipo;
    return this;
  }

  /** Trazabilidad 1:1 con el presupuesto aceptado de origen (RB-34); siempre factura PUNTUAL. */
  fromQuote(presupuestoId: string): this {
    this.presupuestoOrigenId = presupuestoId;
    this.tipo = 'PUNTUAL';
    return this;
  }

  /** Preparado para la facturación recurrente de SLICE-08. */
  fromSubscription(suscripcionId: string): this {
    this.suscripcionId = suscripcionId;
    this.tipo = 'RECURRENTE';
    return this;
  }

  withCategory(categoria: { id: string; nombre: string } | null): this {
    this.categoria = categoria;
    return this;
  }

  withCostCenter(centroCoste: CentroCosteRef | null): this {
    this.centroCoste = centroCoste;
    return this;
  }

  withCurrency(divisa: string, monedaBase: string, tasa: { id: string; tasaMicros: RateMicros } | null): this {
    this.divisa = divisa.trim().toUpperCase();
    this.monedaBase = monedaBase.trim().toUpperCase();
    this.tasa = tasa;
    return this;
  }

  withDates(input: { fechaEmisionPrevista: BusinessDate; fechaVencimiento?: BusinessDate | null; periodoFacturado?: BusinessDate | null }): this {
    this.fechas = {
      fechaEmisionPrevista: input.fechaEmisionPrevista,
      fechaVencimiento: input.fechaVencimiento ?? null,
      periodoFacturado: input.periodoFacturado ?? null,
    };
    return this;
  }

  addLine(line: LineInput): this {
    this.lineas.push({ ...line });
    return this;
  }

  withLines(lines: readonly LineInput[]): this {
    this.lineas.length = 0;
    for (const line of lines) this.addLine(line);
    return this;
  }

  withNotes(notas: string | null): this {
    const value = (notas ?? '').trim();
    this.notas = value.length > 0 ? value : null;
    return this;
  }

  withApprovalThresholds(thresholds: ApprovalThresholds): this {
    this.thresholds = thresholds;
    return this;
  }

  build(): BuiltFacturaDraft {
    if (this.clienteId === null || this.clienteId.trim() === '') {
      throw builderError('La factura debe pertenecer a un cliente.', 'CLIENTE_REQUERIDO');
    }
    if (this.divisa === null || !/^[A-Z]{3}$/.test(this.divisa)) {
      throw builderError('La factura debe indicar una divisa ISO-4217 de 3 letras.', 'DIVISA_REQUERIDA');
    }
    if (this.fechas === null) {
      throw builderError('Indique la fecha de emisión prevista de la factura.', 'FECHAS_REQUERIDAS');
    }
    if (this.lineas.length === 0) {
      throw builderError('La factura debe contener al menos una línea.', 'SIN_LINEAS');
    }
    assertCentroCosteAsignable(this.centroCoste, this.clienteId);

    // RB-21: el plazo particular del cliente prevalece sobre el general del emisor.
    const { fechaEmisionPrevista, periodoFacturado } = this.fechas;
    const plazo = this.condicionesPagoDiasCliente ?? this.plazoDefectoEmisorDias;
    const fechaVencimientoPorDefecto = addDaysBusinessDate(fechaEmisionPrevista, plazo);
    const solicitada = this.fechas.fechaVencimiento;
    const fechaVencimientoPersonalizada = solicitada !== null && compareBusinessDates(solicitada, fechaVencimientoPorDefecto) !== 0;
    const fechaVencimiento = solicitada ?? fechaVencimientoPorDefecto;
    if (compareBusinessDates(fechaVencimiento, fechaEmisionPrevista) < 0) {
      throw builderError(
        `La fecha de vencimiento (${fechaVencimiento}) no puede ser anterior a la fecha de emisión prevista (${fechaEmisionPrevista}).`,
        'VENCIMIENTO_ANTERIOR_EMISION',
      );
    }

    const { lineas, totals } = calculateDocument(this.lineas);

    // FR-30: conversión a moneda base con la tasa histórica (identidad si la divisa ya es la base).
    let tasaCambioHistoricaId: string | null = null;
    let tasaCambioMicrosSnapshot: RateMicros | null = null;
    let importeTotalMonedaBaseCents: Cents | null = null;
    if (this.divisa === this.monedaBase) {
      tasaCambioMicrosSnapshot = IDENTITY_RATE;
      importeTotalMonedaBaseCents = totals.importeTotalCents;
    } else if (this.tasa !== null) {
      tasaCambioHistoricaId = this.tasa.id;
      tasaCambioMicrosSnapshot = rateMicros(this.tasa.tasaMicros);
      importeTotalMonedaBaseCents = convertCentsWithRateMicros(totals.importeTotalCents, tasaCambioMicrosSnapshot);
    }

    const approval = evaluateInvoiceApprovalRequirement(
      {
        importeTotalMonedaBaseCents,
        subtotalBrutoCents: totals.subtotalBrutoCents,
        totalDescuentoCents: totals.totalDescuentoCents,
        maxDescuentoLineaBps: totals.maxDescuentoLineaBps,
        fechaVencimientoPersonalizada,
      },
      this.thresholds,
    );

    return {
      clienteId: this.clienteId,
      suscripcionId: this.suscripcionId,
      presupuestoOrigenId: this.presupuestoOrigenId,
      tipo: this.tipo,
      estado: 'BORRADOR',
      estadoEntrega: 'PENDIENTE',
      divisa: this.divisa,
      fechaEmisionPrevista,
      fechaVencimiento,
      fechaVencimientoPersonalizada,
      periodoFacturado,
      categoriaFacturaId: this.categoria?.id ?? null,
      categoriaNombreSnapshot: this.categoria?.nombre ?? null,
      centroCosteId: this.centroCoste?.id ?? null,
      centroCosteNombreSnapshot: this.centroCoste?.nombre ?? null,
      lineas,
      totals,
      monedaBaseSnapshot: this.monedaBase,
      tasaCambioHistoricaId,
      tasaCambioMicrosSnapshot,
      importeTotalMonedaBaseCents,
      requiereAprobacion: approval.requiereAprobacion,
      motivosAprobacion: approval.motivos,
      notas: this.notas,
    };
  }
}
