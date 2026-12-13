import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import {
  addCents,
  cents,
  convertCentsWithRateMicros as convertCentsWithRateMicrosShared,
  IDENTITY_RATE,
  rateMicros,
  subtractCents,
  ZERO_CENTS,
  type Cents,
} from '../../shared/money';
import type { EstadoProgresoObjetivo } from '../../shared/reporting';
import { bucketKeyForDate, type DateWindowResolution } from './date-windows';

/**
 * Motor puro de cálculo financiero del Dashboard y Objetivos (`FR-13`, `FR-25`, `FR-30`, `NFR-21`, `NFR-22`, `A-15`, `RB-22`).
 * - Cero aritmética en coma flotante: 100 % céntimos enteros (`Cents`) y `BigInt` con redondeo *half-away-from-zero*.
 * - MRR lineal determinista sobre suscripciones `ACTIVA` vigentes, sin IA ni modelos probabilísticos (`A-15`).
 * - Separación estricta entre `COBRADO` e `INCOBRABLE` (`RB-22`, `Q-07`).
 */

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

/** División entera exacta con `BigInt` y redondeo *half-away-from-zero*. */
export function roundDivBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) {
    throw new RangeError('El denominador debe ser un entero positivo.');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  let quotient = absNum / denominator;
  const remainder = absNum % denominator;
  if (remainder * 2n >= denominator) {
    quotient += 1n;
  }
  const signed = negative ? -quotient : quotient;
  if (signed > MAX_SAFE || signed < MIN_SAFE) {
    throw new RangeError('El resultado de la división excede el rango entero seguro.');
  }
  return signed === 0n ? 0 : Number(signed);
}

/** Convierte céntimos enteros mediante tasa en micros (`1_000_000 = 1.000000`) usando `BigInt` *half-away-from-zero*. */
export function convertCentsWithRateMicros(amountCents: Cents, tasaMicros: number): Cents {
  return convertCentsWithRateMicrosShared(amountCents, rateMicros(tasaMicros));
}

/** Resuelve el importe total en moneda base de una factura usando su snapshot congelado (`NFR-21`). */
export function resolveInvoiceTotalBaseCents(input: {
  divisa: string;
  monedaBase: string;
  importeTotalCents: number;
  importeTotalMonedaBaseCents: number | null;
  tasaCambioMicrosSnapshot: number | null;
}): Cents {
  if (input.importeTotalMonedaBaseCents !== null) {
    return cents(input.importeTotalMonedaBaseCents);
  }
  if (input.divisa.toUpperCase() === input.monedaBase.toUpperCase()) {
    return cents(input.importeTotalCents);
  }
  const tasa = input.tasaCambioMicrosSnapshot ?? IDENTITY_RATE;
  return convertCentsWithRateMicros(cents(input.importeTotalCents), tasa);
}

/** Resuelve el saldo pendiente en moneda base de una factura aplicando su tasa congelada de emisión. */
export function resolveInvoicePendingBaseCents(input: {
  divisa: string;
  monedaBase: string;
  saldoPendienteCents: number;
  tasaCambioMicrosSnapshot: number | null;
}): Cents {
  if (input.saldoPendienteCents === 0) return ZERO_CENTS;
  if (input.divisa.toUpperCase() === input.monedaBase.toUpperCase()) {
    return cents(input.saldoPendienteCents);
  }
  const tasa = input.tasaCambioMicrosSnapshot ?? IDENTITY_RATE;
  return convertCentsWithRateMicros(cents(input.saldoPendienteCents), tasa);
}

/** Resuelve el importe en moneda base de una rectificativa emitida. */
export function resolveCreditNoteBaseCents(input: {
  divisa: string;
  monedaBase: string;
  importeRectificacionCents: number;
  importeMonedaBaseCents: number | null;
  tasaCambioMicrosSnapshot: number | null;
}): Cents {
  if (input.importeMonedaBaseCents !== null) {
    return cents(input.importeMonedaBaseCents);
  }
  if (input.divisa.toUpperCase() === input.monedaBase.toUpperCase()) {
    return cents(input.importeRectificacionCents);
  }
  const tasa = input.tasaCambioMicrosSnapshot ?? IDENTITY_RATE;
  return convertCentsWithRateMicros(cents(input.importeRectificacionCents), tasa);
}

/** Resuelve el importe en moneda base de una imputación de cobro conciliado. */
export function resolveCollectionBaseCents(input: {
  divisa: string;
  monedaBase: string;
  importeImputadoCents: number;
  tasaCambioMicros: number | null;
}): Cents {
  if (input.divisa.toUpperCase() === input.monedaBase.toUpperCase()) {
    return cents(input.importeImputadoCents);
  }
  const tasa = input.tasaCambioMicros ?? IDENTITY_RATE;
  return convertCentsWithRateMicros(cents(input.importeImputadoCents), tasa);
}

export type SubscriptionBillingPeriodicity = 'MENSUAL' | 'TRIMESTRAL' | 'ANUAL';

export interface ActiveSubscriptionMrrSample {
  readonly id: string;
  readonly estado: string;
  readonly fechaInicio: BusinessDate;
  readonly fechaFin: BusinessDate | null;
  readonly periodicidadBase: SubscriptionBillingPeriodicity;
  readonly tarifaAcordadaCents: number;
  readonly divisa: string;
  /** Tasa histórica vigente en `fechaReferencia` (divisa → monedaBase), o `null` si no existe. */
  readonly tasaCambioMicrosVigente: number | null;
}

/** Normaliza la tarifa de una suscripción a equivalente mensual entero en su divisa original (`A-15`). */
export function normalizeSubscriptionMonthlyCents(
  tarifaAcordadaCents: number,
  periodicidadBase: SubscriptionBillingPeriodicity,
): Cents {
  const base = cents(tarifaAcordadaCents);
  switch (periodicidadBase) {
    case 'MENSUAL':
      return base;
    case 'TRIMESTRAL':
      return cents(roundDivBigInt(BigInt(base), 3n));
    case 'ANUAL':
      return cents(roundDivBigInt(BigInt(base), 12n));
  }
}

export interface SubscriptionMrrEvaluation {
  readonly eligible: boolean;
  readonly monthlyOriginalCents: Cents;
  readonly monthlyBaseCents: Cents | null;
  readonly missingExchangeRate: boolean;
}

/** Evalúa una suscripción individual para el cálculo determinista de MRR (`A-15`). */
export function evaluateSubscriptionMrr(
  sub: ActiveSubscriptionMrrSample,
  fechaReferencia: BusinessDate,
  monedaBase: string,
): SubscriptionMrrEvaluation {
  if (sub.estado !== 'ACTIVA') {
    return { eligible: false, monthlyOriginalCents: ZERO_CENTS, monthlyBaseCents: null, missingExchangeRate: false };
  }
  if (compareBusinessDates(sub.fechaInicio, fechaReferencia) > 0) {
    return { eligible: false, monthlyOriginalCents: ZERO_CENTS, monthlyBaseCents: null, missingExchangeRate: false };
  }
  if (sub.fechaFin !== null && compareBusinessDates(sub.fechaFin, fechaReferencia) < 0) {
    return { eligible: false, monthlyOriginalCents: ZERO_CENTS, monthlyBaseCents: null, missingExchangeRate: false };
  }

  const monthlyOriginalCents = normalizeSubscriptionMonthlyCents(sub.tarifaAcordadaCents, sub.periodicidadBase);
  if (sub.divisa.toUpperCase() === monedaBase.toUpperCase()) {
    return {
      eligible: true,
      monthlyOriginalCents,
      monthlyBaseCents: monthlyOriginalCents,
      missingExchangeRate: false,
    };
  }
  if (sub.tasaCambioMicrosVigente === null) {
    return {
      eligible: true,
      monthlyOriginalCents,
      monthlyBaseCents: null,
      missingExchangeRate: true,
    };
  }
  return {
    eligible: true,
    monthlyOriginalCents,
    monthlyBaseCents: convertCentsWithRateMicros(monthlyOriginalCents, sub.tasaCambioMicrosVigente),
    missingExchangeRate: false,
  };
}

export interface MrrSummaryResult {
  readonly mrrSuscripcionesActivasCents: Cents;
  readonly suscripcionesActivasCount: number;
  readonly suscripcionesSinTasaCambioCount: number;
}

/** Agregación lineal determinista de MRR de suscripciones activas (`A-15`, sin IA ni modelos probabilísticos). */
export function calculateLinearMrr(
  subscriptions: readonly ActiveSubscriptionMrrSample[],
  fechaReferencia: BusinessDate,
  monedaBase: string,
): MrrSummaryResult {
  let mrr = ZERO_CENTS;
  let activas = 0;
  let sinTasa = 0;

  for (const sub of subscriptions) {
    const evalResult = evaluateSubscriptionMrr(sub, fechaReferencia, monedaBase);
    if (!evalResult.eligible) continue;
    activas += 1;
    if (evalResult.missingExchangeRate || evalResult.monthlyBaseCents === null) {
      sinTasa += 1;
      continue;
    }
    mrr = addCents(mrr, evalResult.monthlyBaseCents);
  }

  return {
    mrrSuscripcionesActivasCents: mrr,
    suscripcionesActivasCount: activas,
    suscripcionesSinTasaCambioCount: sinTasa,
  };
}

/** Calcula la tasa de cobro en puntos básicos (`10000` = 100,00 %). Devuelve `0` si `facturadoNetoCents <= 0`. */
export function calculateTasaCobroBps(cobradoCents: Cents, facturadoNetoCents: Cents): number {
  if (facturadoNetoCents <= 0 || cobradoCents <= 0) return 0;
  return roundDivBigInt(BigInt(cobradoCents) * 10_000n, BigInt(facturadoNetoCents));
}

export interface ObjectiveProgressComputation {
  readonly importeActualCents: Cents;
  readonly restanteCents: Cents;
  readonly progresoBps: number;
  readonly estadoProgreso: EstadoProgresoObjetivo;
}

/** Calcula progreso exacto en puntos básicos, importe restante y estado de un `ObjetivoFinanciero` (`FR-25`). */
export function calculateObjectiveProgress(params: {
  importeObjetivoCents: number;
  importeActualCents: number;
  fechaFin: BusinessDate;
  fechaReferencia: BusinessDate;
}): ObjectiveProgressComputation {
  const objetivo = cents(params.importeObjetivoCents);
  const actual = cents(params.importeActualCents);
  const progresoBps =
    objetivo > 0 && actual > 0 ? roundDivBigInt(BigInt(actual) * 10_000n, BigInt(objetivo)) : 0;
  const restanteCents = actual >= objetivo ? ZERO_CENTS : subtractCents(objetivo, actual);

  let estadoProgreso: EstadoProgresoObjetivo;
  if (actual >= objetivo) {
    estadoProgreso = 'CUMPLIDO';
  } else if (compareBusinessDates(params.fechaReferencia, params.fechaFin) > 0) {
    estadoProgreso = 'NO_ALCANZADO';
  } else {
    estadoProgreso = 'EN_CURSO';
  }

  return {
    importeActualCents: actual,
    restanteCents,
    progresoBps,
    estadoProgreso,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Agregación completa de KPIs, series temporales y desgloses del Dashboard Financiero
 * ---------------------------------------------------------------------------------------------- */

export interface IssuedInvoiceSample {
  readonly id: string;
  readonly estado: string;
  readonly fechaEmision: BusinessDate;
  readonly fechaVencimiento: BusinessDate;
  readonly divisa: string;
  readonly categoria: string;
  readonly importeTotalCents: number;
  readonly importeTotalMonedaBaseCents: number | null;
  readonly saldoPendienteCents: number;
  readonly tasaCambioMicrosSnapshot: number | null;
}

export interface PendingInvoiceSample {
  readonly id: string;
  readonly estado: string;
  readonly fechaVencimiento: BusinessDate;
  readonly divisa: string;
  readonly saldoPendienteCents: number;
  readonly tasaCambioMicrosSnapshot: number | null;
}

export interface EmittedCreditNoteSample {
  readonly id: string;
  readonly fechaEmision: BusinessDate;
  readonly divisa: string;
  readonly importeRectificacionCents: number;
  readonly importeMonedaBaseCents: number | null;
  readonly tasaCambioMicrosSnapshot: number | null;
}

export interface ActiveCollectionSample {
  readonly id: string;
  readonly fechaCobro: BusinessDate;
  readonly divisa: string;
  readonly importeImputadoCents: number;
  readonly tasaCambioMicros: number | null;
}

export interface ApprovedBadDebtSample {
  readonly id: string;
  readonly fechaDeclaracion: BusinessDate;
  readonly importeMonedaBaseCents: number;
}

export interface DashboardComputationInput {
  readonly window: DateWindowResolution;
  readonly monedaBase: string;
  readonly issuedInvoicesInPeriod: readonly IssuedInvoiceSample[];
  readonly openPendingInvoicesAll: readonly PendingInvoiceSample[];
  readonly creditNotesInPeriod: readonly EmittedCreditNoteSample[];
  readonly collectionsInPeriod: readonly ActiveCollectionSample[];
  readonly badDebtInPeriod: readonly ApprovedBadDebtSample[];
  readonly subscriptions: readonly ActiveSubscriptionMrrSample[];
}

export interface DashboardComputationOutput {
  readonly kpis: {
    facturadoBrutoCents: number;
    rectificadoCents: number;
    facturadoNetoCents: number;
    cobradoCents: number;
    pendientePeriodoCents: number;
    pendienteAcumuladoCents: number;
    vencidoPeriodoCents: number;
    vencidoAcumuladoCents: number;
    incobrableCents: number;
    mrrSuscripcionesActivasCents: number;
    suscripcionesActivasCount: number;
    suscripcionesSinTasaCambioCount: number;
    tasaCobroBps: number;
    facturasEmitidasCount: number;
    rectificativasEmitidasCount: number;
    conciliacionesActivasCount: number;
  };
  readonly series: Array<{
    bucketKey: string;
    label: string;
    fechaInicio: BusinessDate;
    fechaFin: BusinessDate;
    facturadoBrutoCents: number;
    rectificadoCents: number;
    facturadoNetoCents: number;
    cobradoCents: number;
    pendienteCents: number;
    vencidoCents: number;
    incobrableCents: number;
  }>;
  readonly desgloseEstados: Array<{
    estado: string;
    count: number;
    importeMonedaBaseCents: number;
    saldoPendienteMonedaBaseCents: number;
  }>;
  readonly desgloseCategorias: Array<{
    categoria: string;
    count: number;
    importeMonedaBaseCents: number;
  }>;
  readonly desgloseDivisas: Array<{
    divisa: string;
    count: number;
    importeOriginalCents: number;
    importeMonedaBaseCents: number;
  }>;
}

/** Determina si una factura abierta está vencida en `fechaReferencia` (estado `VENCIDA` o `fechaVencimiento < fechaReferencia`). */
export function isOpenInvoiceOverdue(estado: string, fechaVencimiento: BusinessDate, fechaReferencia: BusinessDate): boolean {
  if (estado === 'VENCIDA') return true;
  if (estado === 'EMITIDA' && compareBusinessDates(fechaVencimiento, fechaReferencia) < 0) return true;
  return false;
}

/** Calcula de forma pura y determinista todos los KPIs, cubos temporales y desgloses del dashboard. */
export function computeDashboardMetrics(input: DashboardComputationInput): DashboardComputationOutput {
  const { window, monedaBase } = input;
  const bucketMap = new Map<
    string,
    {
      bucketKey: string;
      label: string;
      fechaInicio: BusinessDate;
      fechaFin: BusinessDate;
      facturadoBrutoCents: Cents;
      rectificadoCents: Cents;
      cobradoCents: Cents;
      pendienteCents: Cents;
      vencidoCents: Cents;
      incobrableCents: Cents;
    }
  >();

  for (const bucket of window.buckets) {
    bucketMap.set(bucket.bucketKey, {
      bucketKey: bucket.bucketKey,
      label: bucket.label,
      fechaInicio: bucket.fechaInicio,
      fechaFin: bucket.fechaFin,
      facturadoBrutoCents: ZERO_CENTS,
      rectificadoCents: ZERO_CENTS,
      cobradoCents: ZERO_CENTS,
      pendienteCents: ZERO_CENTS,
      vencidoCents: ZERO_CENTS,
      incobrableCents: ZERO_CENTS,
    });
  }

  let facturadoBruto = ZERO_CENTS;
  let pendientePeriodo = ZERO_CENTS;
  let vencidoPeriodo = ZERO_CENTS;

  const byStatus = new Map<string, { count: number; totalBase: Cents; pendingBase: Cents }>();
  const byCategory = new Map<string, { count: number; totalBase: Cents }>();
  const byCurrency = new Map<string, { count: number; totalOriginal: Cents; totalBase: Cents }>();

  for (const inv of input.issuedInvoicesInPeriod) {
    const totalBase = resolveInvoiceTotalBaseCents({
      divisa: inv.divisa,
      monedaBase,
      importeTotalCents: inv.importeTotalCents,
      importeTotalMonedaBaseCents: inv.importeTotalMonedaBaseCents,
      tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
    });
    const isOpen = inv.estado === 'EMITIDA' || inv.estado === 'VENCIDA';
    const pendingBase = isOpen
      ? resolveInvoicePendingBaseCents({
          divisa: inv.divisa,
          monedaBase,
          saldoPendienteCents: inv.saldoPendienteCents,
          tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
        })
      : ZERO_CENTS;
    const isOverdue = isOpen && pendingBase > 0 && isOpenInvoiceOverdue(inv.estado, inv.fechaVencimiento, window.fechaReferencia);

    facturadoBruto = addCents(facturadoBruto, totalBase);
    if (pendingBase > 0) {
      pendientePeriodo = addCents(pendientePeriodo, pendingBase);
      if (isOverdue) {
        vencidoPeriodo = addCents(vencidoPeriodo, pendingBase);
      }
    }

    const bKey = bucketKeyForDate(inv.fechaEmision, window.bucketGranularity);
    const bucket = bucketMap.get(bKey);
    if (bucket !== undefined) {
      bucket.facturadoBrutoCents = addCents(bucket.facturadoBrutoCents, totalBase);
      if (pendingBase > 0) {
        bucket.pendienteCents = addCents(bucket.pendienteCents, pendingBase);
        if (isOverdue) {
          bucket.vencidoCents = addCents(bucket.vencidoCents, pendingBase);
        }
      }
    }

    const st = byStatus.get(inv.estado) ?? { count: 0, totalBase: ZERO_CENTS, pendingBase: ZERO_CENTS };
    st.count += 1;
    st.totalBase = addCents(st.totalBase, totalBase);
    st.pendingBase = addCents(st.pendingBase, pendingBase);
    byStatus.set(inv.estado, st);

    const catName = inv.categoria.trim().length > 0 ? inv.categoria : 'Sin categoría';
    const cat = byCategory.get(catName) ?? { count: 0, totalBase: ZERO_CENTS };
    cat.count += 1;
    cat.totalBase = addCents(cat.totalBase, totalBase);
    byCategory.set(catName, cat);

    const curKey = inv.divisa.toUpperCase();
    const cur = byCurrency.get(curKey) ?? { count: 0, totalOriginal: ZERO_CENTS, totalBase: ZERO_CENTS };
    cur.count += 1;
    cur.totalOriginal = addCents(cur.totalOriginal, cents(inv.importeTotalCents));
    cur.totalBase = addCents(cur.totalBase, totalBase);
    byCurrency.set(curKey, cur);
  }

  let rectificado = ZERO_CENTS;
  for (const cn of input.creditNotesInPeriod) {
    const cnBase = resolveCreditNoteBaseCents({
      divisa: cn.divisa,
      monedaBase,
      importeRectificacionCents: cn.importeRectificacionCents,
      importeMonedaBaseCents: cn.importeMonedaBaseCents,
      tasaCambioMicrosSnapshot: cn.tasaCambioMicrosSnapshot,
    });
    rectificado = addCents(rectificado, cnBase);
    const bKey = bucketKeyForDate(cn.fechaEmision, window.bucketGranularity);
    const bucket = bucketMap.get(bKey);
    if (bucket !== undefined) {
      bucket.rectificadoCents = addCents(bucket.rectificadoCents, cnBase);
    }
  }

  let cobrado = ZERO_CENTS;
  for (const col of input.collectionsInPeriod) {
    const colBase = resolveCollectionBaseCents({
      divisa: col.divisa,
      monedaBase,
      importeImputadoCents: col.importeImputadoCents,
      tasaCambioMicros: col.tasaCambioMicros,
    });
    cobrado = addCents(cobrado, colBase);
    const bKey = bucketKeyForDate(col.fechaCobro, window.bucketGranularity);
    const bucket = bucketMap.get(bKey);
    if (bucket !== undefined) {
      bucket.cobradoCents = addCents(bucket.cobradoCents, colBase);
    }
  }

  // RB-22 / Q-07: expedientes incobrables aprobados estrictamente separados de cobrado.
  let incobrable = ZERO_CENTS;
  for (const bd of input.badDebtInPeriod) {
    const bdBase = cents(bd.importeMonedaBaseCents);
    incobrable = addCents(incobrable, bdBase);
    const bKey = bucketKeyForDate(bd.fechaDeclaracion, window.bucketGranularity);
    const bucket = bucketMap.get(bKey);
    if (bucket !== undefined) {
      bucket.incobrableCents = addCents(bucket.incobrableCents, bdBase);
    }
  }

  let pendienteAcumulado = ZERO_CENTS;
  let vencidoAcumulado = ZERO_CENTS;
  for (const inv of input.openPendingInvoicesAll) {
    if (inv.estado !== 'EMITIDA' && inv.estado !== 'VENCIDA') continue;
    const pendingBase = resolveInvoicePendingBaseCents({
      divisa: inv.divisa,
      monedaBase,
      saldoPendienteCents: inv.saldoPendienteCents,
      tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
    });
    if (pendingBase <= 0) continue;
    pendienteAcumulado = addCents(pendienteAcumulado, pendingBase);
    if (isOpenInvoiceOverdue(inv.estado, inv.fechaVencimiento, window.fechaReferencia)) {
      vencidoAcumulado = addCents(vencidoAcumulado, pendingBase);
    }
  }

  const facturadoNeto = subtractCents(facturadoBruto, rectificado);
  const mrr = calculateLinearMrr(input.subscriptions, window.fechaReferencia, monedaBase);
  const tasaCobroBps = calculateTasaCobroBps(cobrado, facturadoNeto);

  const series = [...bucketMap.values()].map((b) => ({
    bucketKey: b.bucketKey,
    label: b.label,
    fechaInicio: b.fechaInicio,
    fechaFin: b.fechaFin,
    facturadoBrutoCents: b.facturadoBrutoCents,
    rectificadoCents: b.rectificadoCents,
    facturadoNetoCents: subtractCents(b.facturadoBrutoCents, b.rectificadoCents),
    cobradoCents: b.cobradoCents,
    pendienteCents: b.pendienteCents,
    vencidoCents: b.vencidoCents,
    incobrableCents: b.incobrableCents,
  }));

  return {
    kpis: {
      facturadoBrutoCents: facturadoBruto,
      rectificadoCents: rectificado,
      facturadoNetoCents: facturadoNeto,
      cobradoCents: cobrado,
      pendientePeriodoCents: pendientePeriodo,
      pendienteAcumuladoCents: pendienteAcumulado,
      vencidoPeriodoCents: vencidoPeriodo,
      vencidoAcumuladoCents: vencidoAcumulado,
      incobrableCents: incobrable,
      mrrSuscripcionesActivasCents: mrr.mrrSuscripcionesActivasCents,
      suscripcionesActivasCount: mrr.suscripcionesActivasCount,
      suscripcionesSinTasaCambioCount: mrr.suscripcionesSinTasaCambioCount,
      tasaCobroBps,
      facturasEmitidasCount: input.issuedInvoicesInPeriod.length,
      rectificativasEmitidasCount: input.creditNotesInPeriod.length,
      conciliacionesActivasCount: input.collectionsInPeriod.length,
    },
    series,
    desgloseEstados: [...byStatus.entries()]
      .map(([estado, v]) => ({
        estado,
        count: v.count,
        importeMonedaBaseCents: v.totalBase,
        saldoPendienteMonedaBaseCents: v.pendingBase,
      }))
      .sort((a, b) => b.importeMonedaBaseCents - a.importeMonedaBaseCents),
    desgloseCategorias: [...byCategory.entries()]
      .map(([categoria, v]) => ({
        categoria,
        count: v.count,
        importeMonedaBaseCents: v.totalBase,
      }))
      .sort((a, b) => b.importeMonedaBaseCents - a.importeMonedaBaseCents),
    desgloseDivisas: [...byCurrency.entries()]
      .map(([divisa, v]) => ({
        divisa,
        count: v.count,
        importeOriginalCents: v.totalOriginal,
        importeMonedaBaseCents: v.totalBase,
      }))
      .sort((a, b) => b.importeMonedaBaseCents - a.importeMonedaBaseCents),
  };
}
