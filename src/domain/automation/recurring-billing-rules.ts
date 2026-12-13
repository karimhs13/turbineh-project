import { addDaysBusinessDate, compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { basisPoints, cents, type BasisPoints, type Cents } from '../../shared/money';
import type { EstadoCliente } from '../clients/client-state';
import { FISCAL_FIELD_LABELS, isFiscalDataComplete, missingFiscalFields, type FiscalDataLike } from '../clients/fiscal-validation';
import { ProrrateoDiasRealesStrategy, type CodigoEstrategiaNormativa } from '../subscriptions/prorrateo-strategy';
import { extractYearMonth, toBillingPeriodEnd, toBillingPeriodStart } from './batch-idempotency';

/**
 * Reglas puras de facturación mensual recurrente (FR-05, FR-06, FR-12, FR-31, FR-32, FR-52, FR-53,
 * FR-60, RB-04, RB-11, RB-17, RB-18, RB-21, A-09, Q-01).
 */

export interface RecurringBillingSubscriptionInput {
  readonly id: string;
  readonly fechaInicio: BusinessDate;
  readonly fechaBajaEfectiva: BusinessDate | null;
  readonly tarifaAcordadaCents: number;
  readonly divisa: string;
  readonly estrategiaProrrateo: CodigoEstrategiaNormativa;
  readonly prorrateoInicialCents: number;
  readonly prorrateoDiasFacturados: number;
  readonly prorrateoDiasMes: number;
  readonly condicionesPagoDias: number | null;
}

export interface RecurringBillingEvaluationInput {
  readonly suscripcion: RecurringBillingSubscriptionInput;
  readonly planNombre: string;
  readonly cliente: {
    readonly id: string;
    readonly nombre: string;
    readonly estado: EstadoCliente;
    readonly fiscal: FiscalDataLike | null;
  };
  readonly emisor: {
    readonly pais: string;
    readonly divisaBase: string;
    readonly plazoPagoDefectoDias: number;
  };
  readonly fechaNegocio: BusinessDate;
  readonly serieDisponible: boolean;
  readonly tasaDisponible: boolean;
  readonly periodoAbierto?: boolean;
  readonly facturaExistenteId?: string | null;
}

export type RecurringBillingDecision =
  | {
      readonly decision: 'OMITIR';
      readonly codigoResultado: 'FECHA_INICIO_FUTURA' | 'BAJA_ANTERIOR_AL_PERIODO' | 'FACTURA_YA_EMITIDA';
      readonly detalle: string;
      readonly facturaExistenteId?: string;
    }
  | {
      readonly decision: 'FALLAR';
      readonly codigoResultado:
        | 'CLIENTE_ESTADO_INVALIDO'
        | 'DATOS_FISCALES_INCOMPLETOS'
        | 'SIN_SERIE_ACTIVA'
        | 'SIN_TASA_CAMBIO'
        | 'PERIODO_CERRADO';
      readonly detalle: string;
    }
  | {
      readonly decision: 'FACTURAR';
      readonly yearMonth: string;
      readonly periodoFacturado: BusinessDate;
      readonly aplicaProrrateo: boolean;
      readonly precioUnitarioCents: Cents;
      readonly diasFacturados: number;
      readonly diasMes: number;
      readonly descripcionLinea: string;
      readonly cantidadX100: 100;
      readonly descuentoBps: BasisPoints;
      readonly impuestoBps: BasisPoints;
      readonly plazoDias: number;
      readonly fechaEmision: BusinessDate;
      readonly fechaVencimiento: BusinessDate;
    };

const prorrateoDiasReales = new ProrrateoDiasRealesStrategy();

/**
 * Prioridad de plazo de vencimiento (RB-21, FR-60):
 * `suscripcion.condiciones_pago_dias` > `cliente.datosFiscales.condiciones_pago_dias` > `emisor.plazo_pago_defecto_dias`.
 */
export function resolveDueDateDays(
  suscripcionCondicionesPagoDias: number | null | undefined,
  clienteCondicionesPagoDias: number | null | undefined,
  emisorPlazoPagoDefectoDias: number,
): number {
  return suscripcionCondicionesPagoDias ?? clienteCondicionesPagoDias ?? emisorPlazoPagoDefectoDias;
}

/**
 * Impuesto determinista en facturación recurrente (A-09):
 * 21,00 % (`2100` bps) si el país fiscal del cliente coincide con el país del emisor; `0` bps (exento) si es extranjero.
 */
export function resolveRecurringTaxBps(clientePais: string, emisorPais: string): BasisPoints {
  const normalizedClient = clientePais.trim().toUpperCase();
  const normalizedIssuer = emisorPais.trim().toUpperCase();
  return normalizedClient === normalizedIssuer ? basisPoints(2100) : basisPoints(0);
}

/**
 * Evalúa si una suscripción `ACTIVA` debe facturarse, omitirse o fallar aisladamente para el periodo de `fechaNegocio`.
 */
export function evaluateSubscriptionBillingForPeriod(
  input: RecurringBillingEvaluationInput,
): RecurringBillingDecision {
  const { suscripcion, planNombre, cliente, emisor, fechaNegocio } = input;
  const yearMonth = extractYearMonth(fechaNegocio);
  const periodoFacturado = toBillingPeriodStart(fechaNegocio);
  const ultimoDiaMes = toBillingPeriodEnd(yearMonth);

  // 1. Activación futura (FR-53): fecha_inicio posterior al último día del mes objetivo.
  if (compareBusinessDates(suscripcion.fechaInicio, ultimoDiaMes) > 0) {
    return {
      decision: 'OMITIR',
      codigoResultado: 'FECHA_INICIO_FUTURA',
      detalle: `Suscripción con fecha de inicio futura (${suscripcion.fechaInicio}) posterior al periodo ${yearMonth} (FR-53).`,
    };
  }

  // 2. Baja efectiva anterior al inicio del periodo (FR-12, RB-18).
  if (suscripcion.fechaBajaEfectiva !== null && compareBusinessDates(suscripcion.fechaBajaEfectiva, periodoFacturado) < 0) {
    return {
      decision: 'OMITIR',
      codigoResultado: 'BAJA_ANTERIOR_AL_PERIODO',
      detalle: `Suscripción con fecha de baja efectiva (${suscripcion.fechaBajaEfectiva}) anterior al periodo ${yearMonth} (FR-12, RB-18).`,
    };
  }

  // 3. Comprobación de duplicado previo (NFR-05, Q-05).
  if (input.facturaExistenteId !== undefined && input.facturaExistenteId !== null) {
    return {
      decision: 'OMITIR',
      codigoResultado: 'FACTURA_YA_EMITIDA',
      facturaExistenteId: input.facturaExistenteId,
      detalle: `Ya existe una factura recurrente emitida para esta suscripción en el periodo ${yearMonth} (NFR-05).`,
    };
  }

  // 4. Validaciones bloqueantes aisladas por cliente (FR-31, FR-32, RB-04, RB-11).
  if (cliente.estado !== 'ACTIVO') {
    return {
      decision: 'FALLAR',
      codigoResultado: 'CLIENTE_ESTADO_INVALIDO',
      detalle: `El cliente «${cliente.nombre}» está en estado ${cliente.estado}; solo clientes ACTIVO admiten facturación recurrente (FR-31, RB-06).`,
    };
  }

  if (!isFiscalDataComplete(cliente.fiscal)) {
    const missing = missingFiscalFields(cliente.fiscal).map((f) => FISCAL_FIELD_LABELS[f]);
    return {
      decision: 'FALLAR',
      codigoResultado: 'DATOS_FISCALES_INCOMPLETOS',
      detalle: `Datos fiscales incompletos del cliente «${cliente.nombre}»: falta ${missing.join(', ')} (FR-32, RB-04).`,
    };
  }

  if (input.periodoAbierto === false) {
    return {
      decision: 'FALLAR',
      codigoResultado: 'PERIODO_CERRADO',
      detalle: `El periodo contable para la fecha ${fechaNegocio} está cerrado (RB-08).`,
    };
  }

  if (!input.serieDisponible) {
    return {
      decision: 'FALLAR',
      codigoResultado: 'SIN_SERIE_ACTIVA',
      detalle: `No existe una serie de numeración FACTURA activa para el año ${fechaNegocio.slice(0, 4)} (FR-51).`,
    };
  }

  if (suscripcion.divisa.trim().toUpperCase() !== emisor.divisaBase.trim().toUpperCase() && !input.tasaDisponible) {
    return {
      decision: 'FALLAR',
      codigoResultado: 'SIN_TASA_CAMBIO',
      detalle: `No hay tasa de cambio histórica ${suscripcion.divisa} → ${emisor.divisaBase} disponible para ${fechaNegocio} (FR-30).`,
    };
  }

  // 5. Cálculo de cuota mensual completa vs prorrateo inicial en céntimos enteros (FR-05, FR-06, RB-17, Q-01).
  const isInitialMonth = suscripcion.fechaInicio.slice(0, 7) === yearMonth;
  const startDay = Number(suscripcion.fechaInicio.slice(8, 10));
  const shouldApplyProration = isInitialMonth && startDay >= 2 && suscripcion.estrategiaProrrateo === 'DIAS_REALES';

  let precioUnitarioCents: Cents;
  let diasFacturados: number;
  let diasMes: number;
  let descripcionLinea: string;

  if (shouldApplyProration) {
    const verified = prorrateoDiasReales.calcular({
      tarifaMensualCents: cents(suscripcion.tarifaAcordadaCents),
      fechaInicio: suscripcion.fechaInicio,
      divisa: suscripcion.divisa,
    });
    // Verifica con ProrrateoDiasRealesStrategy y respeta el importe prorrateado entero en céntimos.
    precioUnitarioCents =
      suscripcion.prorrateoInicialCents === verified.importeProrrateadoCents
        ? cents(suscripcion.prorrateoInicialCents)
        : verified.importeProrrateadoCents;
    diasFacturados = verified.diasFacturados;
    diasMes = verified.diasTotalesMes;
    descripcionLinea = `Cuota proporcional ${planNombre} (${yearMonth}, ${diasFacturados}/${diasMes} días)`;
  } else {
    const monthDays = Number(ultimoDiaMes.slice(8, 10));
    precioUnitarioCents = cents(suscripcion.tarifaAcordadaCents);
    diasFacturados = monthDays;
    diasMes = monthDays;
    descripcionLinea = `Cuota mensual ${planNombre} — periodo ${yearMonth}`;
  }

  // 6. Vencimiento e impuesto.
  const plazoDias = resolveDueDateDays(
    suscripcion.condicionesPagoDias,
    cliente.fiscal?.condicionesPagoDias ?? null,
    emisor.plazoPagoDefectoDias,
  );
  const fechaEmision = fechaNegocio;
  const fechaVencimiento = addDaysBusinessDate(fechaEmision, plazoDias);
  const impuestoBps = resolveRecurringTaxBps(cliente.fiscal?.pais ?? emisor.pais, emisor.pais);

  return {
    decision: 'FACTURAR',
    yearMonth,
    periodoFacturado,
    aplicaProrrateo: shouldApplyProration,
    precioUnitarioCents,
    diasFacturados,
    diasMes,
    descripcionLinea,
    cantidadX100: 100,
    descuentoBps: basisPoints(0),
    impuestoBps,
    plazoDias,
    fechaEmision,
    fechaVencimiento,
  };
}
