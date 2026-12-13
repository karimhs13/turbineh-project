import {
  compareBusinessDates,
  daysInMonth,
  diffDaysBusinessDate,
  parseBusinessDate,
  type BusinessDate,
} from '../../shared/datetime';
import { cents, formatMoney } from '../../shared/money';
import type {
  CanalNotificacion,
  DestinatarioReglaAlerta,
  OrigenFalloAlerta,
  TipoCondicionAlerta,
} from '../../shared/operations';
import type { PrioridadIncidencia } from '../../shared/payments';

/**
 * Patrón **Strategy** para evaluación determinista de `ReglaAlertaCorporativa`
 * (`FR-26`, `FR-79`, `NFR-19`, `NFR-31`, `A-13`, `RB-02`).
 *
 * Cero motores BPMN externos, cero IA/ML y aritmética entera en céntimos y puntos básicos.
 */

export interface AlertRuleConfig {
  id: string;
  codigo: string;
  nombre: string;
  tipoCondicion: TipoCondicionAlerta;
  umbralValor: number;
  parametros: {
    ventanaMeses?: number;
    minFacturasHistoricas?: number;
    incluirVencidas?: boolean;
    origenes?: readonly OrigenFalloAlerta[];
  };
  prioridad: PrioridadIncidencia;
  canalDefecto: CanalNotificacion;
  destinatarioTipo: DestinatarioReglaAlerta;
}

export interface InvoiceDeviationSample {
  id: string;
  numeroFactura: string | null;
  clienteId: string;
  clienteNombre: string;
  responsableUsuarioId: string | null;
  tipo: string;
  estado: string;
  fechaEmision: BusinessDate | null;
  importeMonedaBaseCents: number;
  monedaBase: string;
}

export interface UpcomingDueInvoiceSample {
  id: string;
  numeroFactura: string | null;
  clienteId: string;
  clienteNombre: string;
  responsableUsuarioId: string | null;
  estado: string;
  fechaVencimiento: BusinessDate | null;
  saldoPendienteCents: number;
  divisa: string;
}

export interface OperationalFailureSample {
  entidadTipo: 'FACTURA' | 'INCIDENCIA' | 'TAREA_BATCH';
  entidadId: string;
  origen: OrigenFalloAlerta | 'ENTREGA_FALLIDA';
  clienteId: string | null;
  clienteNombre: string | null;
  responsableUsuarioId: string | null;
  titulo: string;
  detalle: string;
  enlaceRuta: string;
}

export interface AlertEvaluationCandidate {
  entidadTipo: 'FACTURA' | 'INCIDENCIA' | 'TAREA_BATCH';
  entidadId: string;
  clienteId: string | null;
  clienteNombre: string | null;
  responsableUsuarioId: string | null;
  titulo: string;
  mensaje: string;
  claveDeduplicacion: string;
  enlaceRuta: string;
  metricas: Record<string, number | string>;
}

export interface AlertRuleEvaluationInput {
  regla: AlertRuleConfig;
  today: BusinessDate;
  facturasRecientes: readonly InvoiceDeviationSample[];
  facturasProximasVencer: readonly UpcomingDueInvoiceSample[];
  fallosOperativos: readonly OperationalFailureSample[];
}

export interface IAlertaRuleStrategy {
  readonly tipoCondicion: TipoCondicionAlerta;
  evaluate(input: AlertRuleEvaluationInput): AlertEvaluationCandidate[];
}

function subtractMonthsBusinessDate(date: BusinessDate, months: number): BusinessDate {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const totalMonths = year * 12 + (month - 1) - months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(day, maxDay);
  return parseBusinessDate(
    `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`,
  );
}

function formatBpsPercent(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = Math.abs(bps % 100);
  return `${whole},${String(frac).padStart(2, '0')} %`;
}

/** Estados que nunca forman parte del histórico comparable (no emitidos o sin validez legal). */
const NON_HISTORICAL_STATES: ReadonlySet<string> = new Set([
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'LISTA_PARA_EMITIR',
  'ANULADA',
  'MIGRADA',
]);

/**
 * Estrategia 1 (`A-13`): detecta desviación porcentual determinista en puntos básicos
 * respecto a la media entera histórica de las últimas facturas del mismo cliente.
 */
export class DesviacionPorcentualStrategy implements IAlertaRuleStrategy {
  readonly tipoCondicion = 'DESVIACION_PORCENTUAL' as const;

  evaluate(input: AlertRuleEvaluationInput): AlertEvaluationCandidate[] {
    const { regla, today, facturasRecientes } = input;
    const ventanaMeses = regla.parametros.ventanaMeses ?? 6;
    const minFacturasHistoricas = regla.parametros.minFacturasHistoricas ?? 2;
    const windowStart = subtractMonthsBusinessDate(today, ventanaMeses);

    // Excluir facturas MIGRADA (no participan ni como candidatas ni como histórico comparable).
    const validas = facturasRecientes.filter(
      (f) => f.tipo !== 'MIGRADA' && f.estado !== 'MIGRADA' && f.estado !== 'ANULADA',
    );

    const byClient = new Map<string, InvoiceDeviationSample[]>();
    for (const inv of validas) {
      const list = byClient.get(inv.clienteId) ?? [];
      list.push(inv);
      byClient.set(inv.clienteId, list);
    }

    const candidates: AlertEvaluationCandidate[] = [];

    for (const factura of validas) {
      if (factura.estado !== 'EMITIDA' && factura.estado !== 'PENDIENTE_APROBACION') continue;

      // El histórico solo incluye facturas ya emitidas (con fecha de emisión) dentro de la ventana
      // y no posteriores a la factura evaluada (o a `today` si aún no tiene fecha de emisión).
      const referenceDate = factura.fechaEmision ?? today;
      const peerInvoices = byClient.get(factura.clienteId) ?? [];
      const historicas = peerInvoices.filter((other) => {
        if (other.id === factura.id) return false;
        if (NON_HISTORICAL_STATES.has(other.estado)) return false;
        if (other.fechaEmision === null) return false;
        if (compareBusinessDates(other.fechaEmision, windowStart) < 0) return false;
        if (compareBusinessDates(other.fechaEmision, referenceDate) > 0) return false;
        return true;
      });

      if (historicas.length < minFacturasHistoricas) continue;

      let sumCents = 0;
      for (const h of historicas) {
        sumCents += h.importeMonedaBaseCents;
      }
      const mediaCents = Math.round(sumCents / historicas.length);
      if (mediaCents <= 0) continue;

      const actualCents = factura.importeMonedaBaseCents;
      const desviacionBps = Math.round((Math.abs(actualCents - mediaCents) * 10_000) / mediaCents);
      if (desviacionBps < regla.umbralValor) continue;

      const etiquetaFactura = factura.numeroFactura ?? `Borrador ${factura.id.slice(0, 8)}`;
      const signo = actualCents >= mediaCents ? '+' : '-';

      candidates.push({
        entidadTipo: 'FACTURA',
        entidadId: factura.id,
        clienteId: factura.clienteId,
        clienteNombre: factura.clienteNombre,
        responsableUsuarioId: factura.responsableUsuarioId,
        titulo: `Desviación de importe (${signo}${formatBpsPercent(desviacionBps)}) en ${etiquetaFactura}`,
        mensaje: `La factura ${etiquetaFactura} de ${factura.clienteNombre} (${formatMoney(cents(actualCents), factura.monedaBase)}) presenta una desviación de ${signo}${formatBpsPercent(desviacionBps)} respecto a la media histórica de ${historicas.length} facturas (${formatMoney(cents(mediaCents), factura.monedaBase)}), superando el umbral configurado (${formatBpsPercent(regla.umbralValor)}).`,
        claveDeduplicacion: `ALERT_RULE:${regla.id}:FACTURA:${factura.id}`,
        enlaceRuta: `/facturacion/${factura.id}`,
        metricas: {
          importeActualCents: actualCents,
          mediaHistoricaCents: mediaCents,
          facturasHistoricasCount: historicas.length,
          desviacionBps,
          umbralBps: regla.umbralValor,
        },
      });
    }

    return candidates;
  }
}

/**
 * Estrategia 2: detecta facturas `EMITIDA` con saldo pendiente cuyo vencimiento cae
 * dentro de los próximos `umbralValor` días naturales (`0 <= diasRestantes <= umbralValor`).
 */
export class VencimientoProximoStrategy implements IAlertaRuleStrategy {
  readonly tipoCondicion = 'VENCIMIENTO_PROXIMO' as const;

  evaluate(input: AlertRuleEvaluationInput): AlertEvaluationCandidate[] {
    const { regla, today, facturasProximasVencer } = input;
    const incluirVencidas = regla.parametros.incluirVencidas === true;
    const candidates: AlertEvaluationCandidate[] = [];

    for (const factura of facturasProximasVencer) {
      if (factura.estado !== 'EMITIDA') continue;
      if (factura.saldoPendienteCents <= 0) continue;
      if (factura.fechaVencimiento === null) continue;

      const diasRestantes = diffDaysBusinessDate(today, factura.fechaVencimiento);
      const matches = incluirVencidas
        ? diasRestantes <= regla.umbralValor
        : diasRestantes >= 0 && diasRestantes <= regla.umbralValor;

      if (!matches) continue;

      const etiquetaFactura = factura.numeroFactura ?? factura.id.slice(0, 8);
      const detalleDias =
        diasRestantes === 0
          ? 'vence hoy'
          : diasRestantes > 0
            ? `vence en ${diasRestantes} ${diasRestantes === 1 ? 'día' : 'días'}`
            : `vencida hace ${Math.abs(diasRestantes)} ${Math.abs(diasRestantes) === 1 ? 'día' : 'días'}`;

      candidates.push({
        entidadTipo: 'FACTURA',
        entidadId: factura.id,
        clienteId: factura.clienteId,
        clienteNombre: factura.clienteNombre,
        responsableUsuarioId: factura.responsableUsuarioId,
        titulo: `Vencimiento próximo: ${etiquetaFactura} (${factura.fechaVencimiento})`,
        mensaje: `La factura ${etiquetaFactura} de ${factura.clienteNombre} con saldo pendiente ${formatMoney(cents(factura.saldoPendienteCents), factura.divisa)} ${detalleDias} (vencimiento ${factura.fechaVencimiento}, umbral ${regla.umbralValor} días).`,
        claveDeduplicacion: `ALERT_RULE:${regla.id}:DUE:${factura.id}:${factura.fechaVencimiento}`,
        enlaceRuta: `/facturacion/${factura.id}`,
        metricas: {
          diasRestantes,
          umbralDias: regla.umbralValor,
          saldoPendienteCents: factura.saldoPendienteCents,
          fechaVencimiento: factura.fechaVencimiento,
        },
      });
    }

    return candidates;
  }
}

/**
 * Estrategia 3: detecta acumulación de fallos operativos (rebotes de correo, entregas fallidas,
 * errores batch o discrepancias) cuando el recuento elegible alcanza `umbralValor`.
 */
export class FalloOperativoStrategy implements IAlertaRuleStrategy {
  readonly tipoCondicion = 'FALLO_OPERATIVO' as const;

  evaluate(input: AlertRuleEvaluationInput): AlertEvaluationCandidate[] {
    const { regla, fallosOperativos } = input;
    const allowedOrigins = new Set<string>(regla.parametros.origenes ?? ['REBOTE_EMAIL', 'BATCH_ERROR']);
    const includeFailedDelivery = allowedOrigins.has('REBOTE_EMAIL');

    const eligible = fallosOperativos.filter(
      (f) => allowedOrigins.has(f.origen) || (includeFailedDelivery && f.origen === 'ENTREGA_FALLIDA'),
    );

    if (eligible.length < regla.umbralValor) {
      return [];
    }

    return eligible.map((fallo) => ({
      entidadTipo: fallo.entidadTipo,
      entidadId: fallo.entidadId,
      clienteId: fallo.clienteId,
      clienteNombre: fallo.clienteNombre,
      responsableUsuarioId: fallo.responsableUsuarioId,
      titulo: `Fallo operativo detectado: ${fallo.titulo}`,
      mensaje: `${fallo.detalle} (acumulados ${eligible.length} fallos activos; umbral configurado: ${regla.umbralValor}).`,
      claveDeduplicacion: `ALERT_RULE:${regla.id}:FAIL:${fallo.entidadId}`,
      enlaceRuta: fallo.enlaceRuta,
      metricas: {
        origen: fallo.origen,
        totalFallosActivos: eligible.length,
        umbralMinimo: regla.umbralValor,
      },
    }));
  }
}

/** Registro polimórfico (Principio Abierto/Cerrado) de estrategias de alertas corporativas. */
export class AlertaRuleStrategyRegistry {
  private readonly strategies = new Map<TipoCondicionAlerta, IAlertaRuleStrategy>();

  constructor(
    initialStrategies: readonly IAlertaRuleStrategy[] = [
      new DesviacionPorcentualStrategy(),
      new VencimientoProximoStrategy(),
      new FalloOperativoStrategy(),
    ],
  ) {
    for (const strategy of initialStrategies) {
      this.strategies.set(strategy.tipoCondicion, strategy);
    }
  }

  get(tipoCondicion: TipoCondicionAlerta): IAlertaRuleStrategy {
    const strategy = this.strategies.get(tipoCondicion);
    if (strategy === undefined) {
      throw new RangeError(`Estrategia de alerta no registrada: ${tipoCondicion}`);
    }
    return strategy;
  }

  listTypes(): TipoCondicionAlerta[] {
    return [...this.strategies.keys()];
  }
}
