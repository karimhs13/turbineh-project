import {
  buildRecurringDeliveryIdempotencyKey,
  buildRecurringInvoiceItemKey,
  buildTaskIdempotencyKey,
  extractYearMonth,
  toBillingPeriodStart,
} from '../../domain/automation/batch-idempotency';
import { evaluateSubscriptionBillingForPeriod } from '../../domain/automation/recurring-billing-rules';
import { ConflictError } from '../../shared/errors';
import { formatMoney, cents } from '../../shared/money';
import type {
  BillingConfigRecord,
  IAccountingPeriodGuard,
  IBillingConfigRepository,
  IExchangeRateRepository,
  ISeriesRepository,
} from '../billing/ports';
import type { IComunicacionesFacade } from '../facades/comunicaciones-facade';
import type { FacturacionFacade } from '../facades/facturacion-facade';
import type { BatchTaskItemRecord, IRecurringBillingQueryPort, RecurringSubscriptionCandidate } from './ports';
import {
  TareaBatchTemplate,
  type BatchExecutionRequest,
  type BatchItemExecutionContext,
  type BatchItemMetadata,
  type BatchItemOutcome,
  type BatchPreviewItemEvaluation,
  type TareaBatchTemplateDeps,
} from './tarea-batch-template';

export interface FacturacionMensualItem {
  candidate: RecurringSubscriptionCandidate;
  config: BillingConfigRecord;
  serieDisponible: boolean;
  tasaDisponible: boolean;
  periodoAbierto: boolean;
  facturaExistente: { id: string; numeroFactura: string | null } | null;
  defaultCategoryId: string | null;
}

export interface FacturacionMensualBatchDeps extends TareaBatchTemplateDeps {
  recurringQuery: IRecurringBillingQueryPort;
  billingConfig: IBillingConfigRepository;
  series: ISeriesRepository;
  exchangeRates: IExchangeRateRepository;
  periodGuard: IAccountingPeriodGuard;
  facturacionFacade: Pick<FacturacionFacade, 'createAndEmitRecurringInvoice'>;
  comunicacionesFacade: Pick<IComunicacionesFacade, 'sendInvoice'>;
}

/**
 * Subclase concreta de `TareaBatchTemplate` para la facturación mensual recurrente del día 1
 * (`FR-05`, `FR-06`, `FR-09`, `FR-31`, `FR-32`, `FR-43`, `FR-52`, `FR-53`, `RB-04`, `RB-11`, `RB-17`, `RB-18`, `RB-21`, `Q-01`, `Q-05`).
 */
export class FacturacionMensualBatch extends TareaBatchTemplate<FacturacionMensualItem> {
  readonly tipoProceso = 'RECURRING_BILLING' as const;

  constructor(private readonly deps: FacturacionMensualBatchDeps) {
    super(deps);
  }

  protected override buildTaskName(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return `Facturación mensual recurrente — ${extractYearMonth(request.fechaNegocio)}`;
  }

  protected override buildIdempotencyKey(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return buildTaskIdempotencyKey('RECURRING_BILLING', request.fechaNegocio);
  }

  protected override resolveTargetPeriod(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return extractYearMonth(request.fechaNegocio);
  }

  protected override async loadEligibleItems(
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<readonly FacturacionMensualItem[]> {
    const config = await this.deps.billingConfig.getConfig();
    if (config === null) {
      return [];
    }

    const periodoFacturado = toBillingPeriodStart(request.fechaNegocio);
    const anio = Number(request.fechaNegocio.slice(0, 4));

    const [candidates, activeSerie, periodoAbierto, existingBySub, defaultCategoryId] = await Promise.all([
      this.deps.recurringQuery.findActiveSubscriptions(),
      this.deps.series.findActive('FACTURA', anio),
      this.deps.periodGuard.isPeriodOpen(request.fechaNegocio),
      this.deps.recurringQuery.findExistingRecurringInvoicesForPeriod(periodoFacturado),
      this.deps.recurringQuery.findDefaultRecurringCategoryId(),
    ]);

    const rateAvailability = new Map<string, boolean>();
    const uniqueCurrencies = [...new Set(candidates.map((c) => c.divisa.trim().toUpperCase()))];
    for (const currency of uniqueCurrencies) {
      if (currency === config.divisaBase.trim().toUpperCase()) {
        rateAvailability.set(currency, true);
      } else {
        const rate = await this.deps.exchangeRates.findLatest(currency, config.divisaBase, request.fechaNegocio);
        rateAvailability.set(currency, rate !== null);
      }
    }

    return candidates.map((candidate) => ({
      candidate,
      config,
      serieDisponible: activeSerie !== null,
      tasaDisponible: rateAvailability.get(candidate.divisa.trim().toUpperCase()) ?? false,
      periodoAbierto,
      facturaExistente: existingBySub.get(candidate.id) ?? null,
      defaultCategoryId,
    }));
  }

  protected override getItemMetadata(
    item: FacturacionMensualItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio'>,
  ): BatchItemMetadata {
    const yearMonth = extractYearMonth(request.fechaNegocio);
    const claveElemento = buildRecurringInvoiceItemKey(item.candidate.id, yearMonth);
    return {
      claveElemento,
      claveIdempotenciaGlobal: `RECURRING_BILLING:${yearMonth}:${claveElemento}`,
      entidadTipo: 'SUSCRIPCION',
      entidadId: item.candidate.id,
      clienteId: item.candidate.clienteId,
      suscripcionId: item.candidate.id,
      facturaId: item.facturaExistente?.id ?? null,
      etiquetaPreview: `${item.candidate.clienteNombre} — ${item.candidate.planNombre}`,
    };
  }

  protected override async evaluatePreviewItem(
    item: FacturacionMensualItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<BatchPreviewItemEvaluation> {
    const decision = this.evaluateCandidate(item, request.fechaNegocio);

    if (decision.decision === 'OMITIR') {
      return {
        accionPrevista: 'OMITIR',
        detalle: decision.detalle,
      };
    }

    if (decision.decision === 'FALLAR') {
      return {
        accionPrevista: 'CON_ERROR_PREVISTO',
        detalle: decision.detalle,
        advertencia: {
          codigo: decision.codigoResultado,
          mensaje: `${item.candidate.clienteNombre}: ${decision.detalle}`,
        },
      };
    }

    const amountText = formatMoney(cents(decision.precioUnitarioCents), item.candidate.divisa);
    const kindLabel = decision.aplicaProrrateo
      ? `prorrateo ${decision.diasFacturados}/${decision.diasMes} días`
      : 'cuota mensual completa';
    return {
      accionPrevista: 'PROCESAR',
      detalle: `Emitirá factura RECURRENTE (${kindLabel}, base ${amountText}, vence ${decision.fechaVencimiento}).`,
    };
  }

  protected override async processItem(
    item: FacturacionMensualItem,
    context: BatchItemExecutionContext,
  ): Promise<BatchItemOutcome> {
    const decision = this.evaluateCandidate(item, context.fechaNegocio);

    if (decision.decision === 'OMITIR') {
      return {
        estado: 'OMITIDO',
        codigoResultado: decision.codigoResultado,
        detalle: decision.detalle,
        clienteId: item.candidate.clienteId,
        suscripcionId: item.candidate.id,
        facturaId: decision.facturaExistenteId ?? null,
      };
    }

    if (decision.decision === 'FALLAR') {
      return {
        estado: 'FALLIDO',
        codigoResultado: decision.codigoResultado,
        detalle: decision.detalle,
        clienteId: item.candidate.clienteId,
        suscripcionId: item.candidate.id,
      };
    }

    let created;
    try {
      created = await this.deps.facturacionFacade.createAndEmitRecurringInvoice({
        actor: context.actor,
        ctx: context.ctx,
        suscripcionId: item.candidate.id,
        clienteId: item.candidate.clienteId,
        divisa: item.candidate.divisa,
        fechaEmision: decision.fechaEmision,
        fechaVencimiento: decision.fechaVencimiento,
        periodoFacturado: decision.periodoFacturado,
        descripcionLinea: decision.descripcionLinea,
        precioUnitarioCents: decision.precioUnitarioCents,
        impuestoBps: decision.impuestoBps,
        creadoPorUsuarioId: item.candidate.responsableUsuarioId ?? item.candidate.creadoPorUsuarioId,
        categoriaFacturaId: item.defaultCategoryId,
        notas: `Factura recurrente automática del periodo ${decision.yearMonth}.`,
      });
    } catch (error) {
      if (error instanceof ConflictError && error.details?.['conflictType'] === 'RECURRING_INVOICE_DUPLICATE') {
        return {
          estado: 'OMITIDO',
          codigoResultado: 'FACTURA_YA_EMITIDA',
          detalle: `La suscripción ya cuenta con una factura recurrente emitida para el periodo ${decision.yearMonth} (NFR-05).`,
          clienteId: item.candidate.clienteId,
          suscripcionId: item.candidate.id,
        };
      }
      throw error;
    }

    let deliveryNote = 'Envío automático desactivado.';
    let codigoResultado: 'FACTURA_EMITIDA' | 'FACTURA_EMITIDA_SIN_ENVIO' | 'FACTURA_EMITIDA_ENVIO_PENDIENTE' =
      'FACTURA_EMITIDA_SIN_ENVIO';
    let finalEstadoEntrega = created.estadoEntrega;

    if (context.enviarFacturas) {
      try {
        const sendResult = await this.deps.comunicacionesFacade.sendInvoice(
          context.actor,
          created.facturaId,
          {
            fechaEnvioSimulada: context.fechaNegocio,
            bypassCalendarioLaboral: false,
          },
          context.ctx,
          null,
          {
            tareaBatchId: context.taskId,
            customKeyBuilder: (personaContactoId) =>
              buildRecurringDeliveryIdempotencyKey(created.facturaId, personaContactoId),
          },
        );
        finalEstadoEntrega = sendResult.body.estadoEntrega;
        if (sendResult.body.advertencias.length > 0) {
          codigoResultado = 'FACTURA_EMITIDA_ENVIO_PENDIENTE';
          deliveryNote = sendResult.body.advertencias.map((a) => a.mensaje).join(' ');
        } else if (sendResult.body.estadoEntrega === 'ENTREGADA') {
          codigoResultado = 'FACTURA_EMITIDA';
          deliveryNote = `Enviada por correo a ${sendResult.body.envios.length} contacto(s).`;
        } else {
          codigoResultado = 'FACTURA_EMITIDA_ENVIO_PENDIENTE';
          deliveryNote = `Envío registrado con estado de entrega ${sendResult.body.estadoEntrega}.`;
        }
      } catch (error) {
        // FR-32 / A-17: un fallo de envío jamás revierte ni invalida la factura emitida.
        codigoResultado = 'FACTURA_EMITIDA_ENVIO_PENDIENTE';
        deliveryNote = `Factura emitida; envío automático pendiente por incidencia de canal: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    const totalText = formatMoney(cents(created.importeTotalCents), created.divisa);
    return {
      estado: 'EXITOSO',
      codigoResultado,
      detalle: `Emitida ${created.numeroFactura} (${totalText}${decision.aplicaProrrateo ? ', prorrateada' : ''}). ${deliveryNote}`,
      clienteId: item.candidate.clienteId,
      suscripcionId: item.candidate.id,
      facturaId: created.facturaId,
      datos: {
        numeroFactura: created.numeroFactura,
        importeTotalCents: created.importeTotalCents,
        divisa: created.divisa,
        aplicaProrrateo: decision.aplicaProrrateo,
        estadoEntrega: finalEstadoEntrega,
        pdfDocumentId: created.pdfDocumentId,
      },
    };
  }

  protected override buildSummary(items: readonly BatchTaskItemRecord[]): Record<string, unknown> {
    let facturasEmitidas = 0;
    let facturasProrrateadas = 0;
    let omitidasYaEmitidas = 0;
    let omitidasOtras = 0;
    let erroresAislados = 0;

    for (const item of items) {
      if (item.estado === 'EXITOSO') {
        facturasEmitidas += 1;
        if (item.datos?.['aplicaProrrateo'] === true) {
          facturasProrrateadas += 1;
        }
      } else if (item.estado === 'OMITIDO') {
        if (item.codigoResultado === 'FACTURA_YA_EMITIDA') omitidasYaEmitidas += 1;
        else omitidasOtras += 1;
      } else {
        erroresAislados += 1;
      }
    }

    return {
      facturasEmitidas,
      facturasProrrateadas,
      omitidasYaEmitidas,
      omitidasOtras,
      erroresAislados,
    };
  }

  private evaluateCandidate(item: FacturacionMensualItem, fechaNegocio: BatchExecutionRequest['fechaNegocio']) {
    return evaluateSubscriptionBillingForPeriod({
      suscripcion: {
        id: item.candidate.id,
        fechaInicio: item.candidate.fechaInicio,
        fechaBajaEfectiva: item.candidate.fechaBajaEfectiva,
        tarifaAcordadaCents: item.candidate.tarifaAcordadaCents,
        divisa: item.candidate.divisa,
        estrategiaProrrateo: item.candidate.estrategiaProrrateo,
        prorrateoInicialCents: item.candidate.prorrateoInicialCents,
        prorrateoDiasFacturados: item.candidate.prorrateoDiasFacturados,
        prorrateoDiasMes: item.candidate.prorrateoDiasMes,
        condicionesPagoDias: item.candidate.condicionesPagoDias,
      },
      planNombre: item.candidate.planNombre,
      cliente: {
        id: item.candidate.clienteId,
        nombre: item.candidate.clienteNombre,
        estado: item.candidate.clienteEstado,
        fiscal: item.candidate.clienteFiscal,
      },
      emisor: {
        pais: item.config.pais,
        divisaBase: item.config.divisaBase,
        plazoPagoDefectoDias: item.config.plazoPagoDefectoDias,
      },
      fechaNegocio,
      serieDisponible: item.serieDisponible,
      tasaDisponible: item.tasaDisponible,
      periodoAbierto: item.periodoAbierto,
      facturaExistenteId: item.facturaExistente?.id ?? null,
    });
  }
}
