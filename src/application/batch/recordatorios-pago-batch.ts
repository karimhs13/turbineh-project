import {
  buildDeferredDeliveryItemKey,
  buildReminderItemKey,
  buildTaskIdempotencyKey,
} from '../../domain/automation/batch-idempotency';
import { parseFiscalSnapshot } from '../billing/mappers';
import { evaluateReminderRule, type ReminderRuleMatch } from '../../domain/automation/reminder-schedule';
import type { IComunicacionesFacade } from '../facades/comunicaciones-facade';
import type {
  BatchTaskItemRecord,
  DeferredDeliveryCandidate,
  IReminderQueryPort,
  ReminderInvoiceDbCandidate,
} from './ports';
import {
  TareaBatchTemplate,
  type BatchExecutionRequest,
  type BatchItemExecutionContext,
  type BatchItemMetadata,
  type BatchItemOutcome,
  type BatchPreviewItemEvaluation,
  type TareaBatchTemplateDeps,
} from './tarea-batch-template';

export type RecordatorioBatchItem =
  | { kind: 'DEFERRED_DELIVERY'; delivery: DeferredDeliveryCandidate }
  | { kind: 'REMINDER_INVOICE'; invoice: ReminderInvoiceDbCandidate; match: ReminderRuleMatch };

export interface RecordatoriosPagoBatchDeps extends TareaBatchTemplateDeps {
  reminderQuery: IReminderQueryPort;
  comunicacionesFacade: Pick<IComunicacionesFacade, 'sendInvoiceReminder' | 'dispatchDeferredDelivery' | 'checkBusinessDay'>;
}

const CLOSED_INVOICE_STATES = new Set(['PAGADA', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE']);

/**
 * Subclase concreta de `TareaBatchTemplate` para el ciclo diario de recordatorios de pago y despacho de
 * envíos aplazados por calendario laboral (`FR-10`, `FR-60`, `FR-61`, `RB-03`, `RB-20`, `RB-21`, `RB-26`).
 */
export class RecordatoriosPagoBatch extends TareaBatchTemplate<RecordatorioBatchItem> {
  readonly tipoProceso = 'PAYMENT_REMINDERS' as const;

  constructor(private readonly deps: RecordatoriosPagoBatchDeps) {
    super(deps);
  }

  protected override buildTaskName(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return `Ciclo de recordatorios de pago — ${request.fechaNegocio}`;
  }

  protected override buildIdempotencyKey(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return buildTaskIdempotencyKey('PAYMENT_REMINDERS', request.fechaNegocio);
  }

  protected override resolveTargetPeriod(): null {
    return null;
  }

  protected override async loadEligibleItems(
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<readonly RecordatorioBatchItem[]> {
    const [deferred, openInvoices] = await Promise.all([
      this.deps.reminderQuery.findDeferredDeliveriesDue(request.fechaNegocio),
      this.deps.reminderQuery.findOpenInvoicesForReminders(),
    ]);

    const items: RecordatorioBatchItem[] = [];

    // Fase 1 — Envíos previamente aplazados por festivo cuya fecha_programada ha llegado (RB-03).
    for (const delivery of deferred) {
      items.push({ kind: 'DEFERRED_DELIVERY', delivery });
    }

    // Fase 2 — Facturas abiertas cuyo hito de cadencia (emisión, -3d, -1d, +2d/+4d/...) coincide hoy (FR-10).
    for (const invoice of openInvoices) {
      const match = evaluateReminderRule(
        {
          id: invoice.id,
          estado: invoice.estado,
          tipo: invoice.tipo,
          fechaEmision: invoice.fechaEmision,
          fechaVencimiento: invoice.fechaVencimiento,
          saldoPendienteCents: invoice.saldoPendienteCents,
        },
        request.fechaNegocio,
      );
      if (match !== null) {
        items.push({ kind: 'REMINDER_INVOICE', invoice, match });
      }
    }

    return items;
  }

  protected override getItemMetadata(item: RecordatorioBatchItem): BatchItemMetadata {
    if (item.kind === 'DEFERRED_DELIVERY') {
      const claveElemento = buildDeferredDeliveryItemKey(item.delivery.id);
      return {
        claveElemento,
        claveIdempotenciaGlobal: `PAYMENT_REMINDERS:${claveElemento}`,
        entidadTipo: 'ENVIO',
        entidadId: item.delivery.id,
        clienteId: item.delivery.clienteId,
        facturaId: item.delivery.facturaId,
        etiquetaPreview: `Envío aplazado (${item.delivery.claveAviso}) → ${item.delivery.destinatario}`,
      };
    }

    const claveElemento = buildReminderItemKey(item.invoice.id, item.match.tag);
    return {
      claveElemento,
      claveIdempotenciaGlobal: `PAYMENT_REMINDERS:${claveElemento}`,
      entidadTipo: 'FACTURA',
      entidadId: item.invoice.id,
      clienteId: item.invoice.clienteId,
      facturaId: item.invoice.id,
      etiquetaPreview: `${item.invoice.numeroFactura ?? item.invoice.id} — ${item.invoice.clienteNombre} (${item.match.tag})`,
    };
  }

  protected override async evaluatePreviewItem(
    item: RecordatorioBatchItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<BatchPreviewItemEvaluation> {
    if (item.kind === 'DEFERRED_DELIVERY') {
      const { delivery } = item;
      const isReminder = delivery.claveAviso !== 'FACTURA_EMITIDA';
      const closed =
        delivery.facturaEstado !== null &&
        (CLOSED_INVOICE_STATES.has(delivery.facturaEstado) ||
          (isReminder && ((delivery.facturaSaldoPendienteCents ?? 0) <= 0 || delivery.recordatoriosPausados)));
      if (closed) {
        return {
          accionPrevista: 'OMITIR',
          detalle: 'La factura asociada está cerrada, saldada o con recordatorios pausados.',
        };
      }
      return {
        accionPrevista: 'PROCESAR',
        detalle: `Despachará envío aplazado desde ${delivery.aplazadoDesdeFecha} para ${delivery.destinatario}.`,
      };
    }

    if (item.invoice.recordatoriosPausados) {
      return {
        accionPrevista: 'OMITIR',
        detalle: `Recordatorio ${item.match.tag} omitido porque la factura tiene recordatorios pausados (RB-20, FR-61).`,
      };
    }

    // Misma resolución de país que la ejecución real (`sendInvoiceReminder`): emisor del snapshot fiscal o `ES`.
    const countryCode = parseFiscalSnapshot(item.invoice.datosFiscalesEmision)?.emisor.pais ?? 'ES';
    const dayCheck = await this.deps.comunicacionesFacade.checkBusinessDay(request.fechaNegocio, countryCode);
    if (!dayCheck.esDiaHabil) {
      return {
        accionPrevista: 'PROCESAR',
        detalle: `Recordatorio ${item.match.tag} (${item.match.claveAviso}): se programará aplazado al ${dayCheck.siguienteDiaHabil} por día no laborable (RB-03).`,
      };
    }

    return {
      accionPrevista: 'PROCESAR',
      detalle: `Enviará recordatorio ${item.match.tag} (${item.match.claveAviso}, vence ${item.invoice.fechaVencimiento}).`,
    };
  }

  protected override async processItem(
    item: RecordatorioBatchItem,
    context: BatchItemExecutionContext,
  ): Promise<BatchItemOutcome> {
    if (item.kind === 'DEFERRED_DELIVERY') {
      const result = await this.deps.comunicacionesFacade.dispatchDeferredDelivery({
        actor: context.actor,
        deliveryId: item.delivery.id,
        fechaNegocio: context.fechaNegocio,
        ctx: context.ctx,
      });

      switch (result.outcome) {
        case 'DESPACHADO':
          return {
            estado: 'EXITOSO',
            codigoResultado: 'ENVIO_APLAZADO_DESPACHADO',
            detalle: result.detalle,
            clienteId: item.delivery.clienteId,
            facturaId: item.delivery.facturaId,
          };
        case 'DIA_NO_HABIL':
          return {
            estado: 'OMITIDO',
            codigoResultado: 'ENVIO_APLAZADO_DIA_NO_HABIL',
            detalle: result.detalle,
            clienteId: item.delivery.clienteId,
            facturaId: item.delivery.facturaId,
          };
        case 'FACTURA_CERRADA_O_PAUSADA':
          return {
            estado: 'OMITIDO',
            codigoResultado: 'FACTURA_CERRADA_O_PAUSADA',
            detalle: result.detalle,
            clienteId: item.delivery.clienteId,
            facturaId: item.delivery.facturaId,
          };
        case 'YA_PROCESADO':
          return {
            estado: 'OMITIDO',
            codigoResultado: 'RECORDATORIO_YA_ENVIADO',
            detalle: result.detalle,
            clienteId: item.delivery.clienteId,
            facturaId: item.delivery.facturaId,
          };
        case 'FALLIDO':
          return {
            estado: 'FALLIDO',
            codigoResultado: 'ENVIO_FALLIDO',
            detalle: result.detalle,
            clienteId: item.delivery.clienteId,
            facturaId: item.delivery.facturaId,
          };
      }
    }

    // Fase 2: recordatorio programado según cadencia FR-10.
    if (item.invoice.recordatoriosPausados) {
      return {
        estado: 'OMITIDO',
        codigoResultado: 'RECORDATORIO_PAUSADO',
        detalle: `Factura ${item.invoice.numeroFactura ?? item.invoice.id} con recordatorios pausados; se omite ${item.match.tag} (RB-20, FR-61).`,
        clienteId: item.invoice.clienteId,
        facturaId: item.invoice.id,
        datos: { claveAviso: item.match.claveAviso, tag: item.match.tag },
      };
    }

    const result = await this.deps.comunicacionesFacade.sendInvoiceReminder({
      actor: context.actor,
      facturaId: item.invoice.id,
      claveAviso: item.match.claveAviso,
      tag: item.match.tag,
      fechaProgramada: context.fechaNegocio,
      tareaBatchId: context.taskId,
      ctx: context.ctx,
    });

    const baseData = {
      claveAviso: item.match.claveAviso,
      tag: item.match.tag,
      enviosCreados: result.enviosCreados,
      enviosAplazados: result.enviosAplazados,
      enviosFallidos: result.enviosFallidos,
      enviosYaExistentes: result.enviosYaExistentes,
    };

    switch (result.status) {
      case 'ENVIADO':
        return {
          estado: 'EXITOSO',
          codigoResultado: 'RECORDATORIO_ENVIADO',
          detalle: result.detalle,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          datos: baseData,
        };
      case 'APLAZADO':
        return {
          estado: 'EXITOSO',
          codigoResultado: 'RECORDATORIO_APLAZADO',
          detalle: result.detalle,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          datos: baseData,
        };
      case 'YA_ENVIADO':
        return {
          estado: 'OMITIDO',
          codigoResultado: 'RECORDATORIO_YA_ENVIADO',
          detalle: result.detalle,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          datos: baseData,
        };
      case 'SIN_CONTACTOS':
        return {
          estado: 'OMITIDO',
          codigoResultado: 'SIN_CONTACTOS_FACTURACION',
          detalle: result.detalle,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          datos: baseData,
        };
      case 'FALLIDO':
        return {
          estado: 'FALLIDO',
          codigoResultado: 'ENVIO_FALLIDO',
          detalle: result.detalle,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          datos: baseData,
        };
    }
  }

  protected override buildSummary(items: readonly BatchTaskItemRecord[]): Record<string, unknown> {
    let aplazadosDespachados = 0;
    let recordatoriosEnviados = 0;
    let recordatoriosAplazados = 0;
    let omitidosPausados = 0;
    let omitidosYaEnviados = 0;
    let omitidosSinContactos = 0;
    let fallidos = 0;

    for (const item of items) {
      if (item.codigoResultado === 'ENVIO_APLAZADO_DESPACHADO') aplazadosDespachados += 1;
      else if (item.codigoResultado === 'RECORDATORIO_ENVIADO') recordatoriosEnviados += 1;
      else if (item.codigoResultado === 'RECORDATORIO_APLAZADO') recordatoriosAplazados += 1;
      else if (item.codigoResultado === 'RECORDATORIO_PAUSADO') omitidosPausados += 1;
      else if (item.codigoResultado === 'RECORDATORIO_YA_ENVIADO') omitidosYaEnviados += 1;
      else if (item.codigoResultado === 'SIN_CONTACTOS_FACTURACION') omitidosSinContactos += 1;
      else if (item.estado === 'FALLIDO') fallidos += 1;
    }

    return {
      aplazadosDespachados,
      recordatoriosEnviados,
      recordatoriosAplazados,
      omitidosPausados,
      omitidosYaEnviados,
      omitidosSinContactos,
      fallidos,
    };
  }
}
