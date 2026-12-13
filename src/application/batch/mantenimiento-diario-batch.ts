import {
  buildMaintenanceDelegationItemKey,
  buildMaintenanceOverdueItemKey,
  buildMaintenanceReactivationItemKey,
  buildTaskIdempotencyKey,
} from '../../domain/automation/batch-idempotency';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { nowUtcIso, type BusinessDate } from '../../shared/datetime';
import type { FacturacionFacade } from '../facades/facturacion-facade';
import type { ITempReportCleanupService } from '../reporting/ports';
import type { RequestContext } from '../security/types';
import type {
  BatchTaskItemRecord,
  ExpiredDelegationCandidate,
  IMaintenanceQueryPort,
  OverdueInvoiceCandidate,
  ReactivationSubscriptionCandidate,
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

export type MantenimientoDiarioItem =
  | { kind: 'OVERDUE_INVOICE'; invoice: OverdueInvoiceCandidate }
  | { kind: 'REACTIVATION_DUE'; subscription: ReactivationSubscriptionCandidate }
  | { kind: 'EXPIRED_DELEGATION'; delegation: ExpiredDelegationCandidate };

export interface MantenimientoDiarioBatchDeps extends TareaBatchTemplateDeps {
  maintenanceQuery: IMaintenanceQueryPort;
  facturacionFacade: Pick<FacturacionFacade, 'markInvoiceOverdueAutomated'>;
  /** Gancho opcional (SLICE-10) para evaluar las reglas de alerta corporativa activas en el ciclo diario. */
  alertRulesEvaluator?: {
    evaluateActiveAlertRules(
      actor: null,
      input: { fechaNegocio: BusinessDate },
      ctx: RequestContext,
    ): Promise<unknown>;
  };
  /** Gancho opcional (SLICE-11, NFR-26) para limpiar informes temporales expirados en `tmp/reports/`. */
  tempReportCleaner?: ITempReportCleanupService;
  /** Gancho opcional (SLICE-12, FR-15, FR-76) para generar la copia de seguridad lógica diaria. */
  backupRunner?: {
    run(request: {
      origen: 'CRON';
      fechaNegocio: BusinessDate;
      actor: null;
      ctx: RequestContext;
      tareaBatchId: string;
    }): Promise<unknown>;
  };
}

const DELEGATION_EXPIRATION_REASON = 'Expiración automática por fin de periodo (batch diario)';

/**
 * Subclase concreta de `TareaBatchTemplate` para el mantenimiento diario:
 * 1. Transición automática de facturas `EMITIDA` vencidas a `VENCIDA` vía `FacturaState`.
 * 2. Aviso auditable de reactivación prevista para suscripciones `SUSPENDIDA` sin reactivarlas (`FR-54`).
 * 3. Expiración automática de delegaciones temporales vencidas (`FR-73`).
 */
export class MantenimientoDiarioBatch extends TareaBatchTemplate<MantenimientoDiarioItem> {
  readonly tipoProceso = 'DAILY_MAINTENANCE' as const;

  constructor(private readonly deps: MantenimientoDiarioBatchDeps) {
    super(deps);
  }

  override async execute(request: BatchExecutionRequest) {
    const result = await super.execute(request);
    if (this.deps.alertRulesEvaluator !== undefined && result.tarea.estado !== 'FALLIDA') {
      try {
        await this.deps.alertRulesEvaluator.evaluateActiveAlertRules(
          null,
          { fechaNegocio: request.fechaNegocio },
          request.ctx,
        );
      } catch (error) {
        // La evaluación de alertas no bloquea el cierre del mantenimiento diario, pero queda trazada.
        console.error(
          JSON.stringify({
            timestamp: nowUtcIso(),
            level: 'error',
            event: 'batch.alert_rules_evaluation_failed',
            tareaId: result.tarea.id,
            fechaNegocio: request.fechaNegocio,
            requestId: request.ctx.requestId,
            message: error instanceof Error ? error.message : 'Error desconocido',
          }),
        );
      }
    }
    if (this.deps.tempReportCleaner !== undefined && result.tarea.estado !== 'FALLIDA') {
      try {
        await this.deps.tempReportCleaner.cleanupExpired(null, nowUtcIso(this.clock), request.ctx);
      } catch (error) {
        // La limpieza de informes temporales no bloquea el mantenimiento diario, pero queda trazada (NFR-26).
        console.error(
          JSON.stringify({
            timestamp: nowUtcIso(),
            level: 'error',
            event: 'batch.temp_reports_cleanup_failed',
            tareaId: result.tarea.id,
            fechaNegocio: request.fechaNegocio,
            requestId: request.ctx.requestId,
            message: error instanceof Error ? error.message : 'Error desconocido',
          }),
        );
      }
    }
    if (this.deps.backupRunner !== undefined && result.tarea.estado !== 'FALLIDA') {
      try {
        await this.deps.backupRunner.run({
          origen: 'CRON',
          fechaNegocio: request.fechaNegocio,
          actor: null,
          ctx: request.ctx,
          tareaBatchId: result.tarea.id,
        });
      } catch (error) {
        // La copia de seguridad diaria no bloquea el cierre del mantenimiento diario, pero queda trazada (FR-15).
        console.error(
          JSON.stringify({
            timestamp: nowUtcIso(),
            level: 'error',
            event: 'batch.daily_backup_failed',
            tareaId: result.tarea.id,
            fechaNegocio: request.fechaNegocio,
            requestId: request.ctx.requestId,
            message: error instanceof Error ? error.message : 'Error desconocido',
          }),
        );
      }
    }
    return result;
  }

  protected override buildTaskName(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return `Mantenimiento diario — ${request.fechaNegocio}`;
  }

  protected override buildIdempotencyKey(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return buildTaskIdempotencyKey('DAILY_MAINTENANCE', request.fechaNegocio);
  }

  protected override resolveTargetPeriod(): null {
    return null;
  }

  protected override async loadEligibleItems(
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<readonly MantenimientoDiarioItem[]> {
    const [overdueInvoices, reactivationSubs, expiredDelegations] = await Promise.all([
      this.deps.maintenanceQuery.findOverdueCandidateInvoices(request.fechaNegocio),
      this.deps.maintenanceQuery.findReactivationDueSubscriptions(request.fechaNegocio),
      this.deps.maintenanceQuery.findExpiredDelegations(request.fechaNegocio),
    ]);

    return [
      ...overdueInvoices.map((invoice): MantenimientoDiarioItem => ({ kind: 'OVERDUE_INVOICE', invoice })),
      ...reactivationSubs.map((subscription): MantenimientoDiarioItem => ({ kind: 'REACTIVATION_DUE', subscription })),
      ...expiredDelegations.map((delegation): MantenimientoDiarioItem => ({ kind: 'EXPIRED_DELEGATION', delegation })),
    ];
  }

  protected override getItemMetadata(
    item: MantenimientoDiarioItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio'>,
  ): BatchItemMetadata {
    switch (item.kind) {
      case 'OVERDUE_INVOICE': {
        const claveElemento = buildMaintenanceOverdueItemKey(item.invoice.id);
        return {
          claveElemento,
          claveIdempotenciaGlobal: `DAILY_MAINTENANCE:${request.fechaNegocio}:${claveElemento}`,
          entidadTipo: 'FACTURA',
          entidadId: item.invoice.id,
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
          etiquetaPreview: `Vencimiento factura ${item.invoice.numeroFactura ?? item.invoice.id} — ${item.invoice.clienteNombre}`,
        };
      }
      case 'REACTIVATION_DUE': {
        const claveElemento = buildMaintenanceReactivationItemKey(item.subscription.id);
        return {
          claveElemento,
          claveIdempotenciaGlobal: `DAILY_MAINTENANCE:${request.fechaNegocio}:${claveElemento}`,
          entidadTipo: 'SUSCRIPCION',
          entidadId: item.subscription.id,
          clienteId: item.subscription.clienteId,
          suscripcionId: item.subscription.id,
          etiquetaPreview: `Aviso de reactivación: ${item.subscription.clienteNombre} — ${item.subscription.planNombre}`,
        };
      }
      case 'EXPIRED_DELEGATION': {
        const claveElemento = buildMaintenanceDelegationItemKey(item.delegation.id);
        return {
          claveElemento,
          claveIdempotenciaGlobal: `DAILY_MAINTENANCE:${request.fechaNegocio}:${claveElemento}`,
          entidadTipo: 'DELEGACION',
          entidadId: item.delegation.id,
          clienteId: item.delegation.clienteId,
          etiquetaPreview: `Expiración delegación ${item.delegation.id.slice(0, 8)} (fin ${item.delegation.fechaFin})`,
        };
      }
    }
  }

  protected override async evaluatePreviewItem(
    item: MantenimientoDiarioItem,
  ): Promise<BatchPreviewItemEvaluation> {
    switch (item.kind) {
      case 'OVERDUE_INVOICE':
        return {
          accionPrevista: 'PROCESAR',
          detalle: `Pasará de EMITIDA a VENCIDA (venció el ${item.invoice.fechaVencimiento}).`,
        };
      case 'REACTIVATION_DUE':
        return {
          accionPrevista: 'PROCESAR',
          detalle: `Emitirá aviso de reactivación prevista (${item.subscription.fechaReactivacionPrevista}) manteniendo la suscripción SUSPENDIDA (FR-54).`,
        };
      case 'EXPIRED_DELEGATION':
        return {
          accionPrevista: 'PROCESAR',
          detalle: `Expirará automáticamente la delegación temporal finalizada el ${item.delegation.fechaFin} (FR-73).`,
        };
    }
  }

  protected override async processItem(
    item: MantenimientoDiarioItem,
    context: BatchItemExecutionContext,
  ): Promise<BatchItemOutcome> {
    if (item.kind === 'OVERDUE_INVOICE') {
      const result = await this.deps.facturacionFacade.markInvoiceOverdueAutomated(
        context.actor,
        item.invoice.id,
        context.fechaNegocio,
        context.ctx,
      );
      if (!result.transitioned) {
        return {
          estado: 'OMITIDO',
          codigoResultado: 'FACTURA_YA_NO_VENCIBLE',
          detalle: result.reason ?? 'La factura ya no está en estado EMITIDA.',
          clienteId: item.invoice.clienteId,
          facturaId: item.invoice.id,
        };
      }
      return {
        estado: 'EXITOSO',
        codigoResultado: 'FACTURA_MARCADA_VENCIDA',
        detalle: `Factura ${result.numeroFactura ?? item.invoice.id} marcada como VENCIDA (vencimiento ${item.invoice.fechaVencimiento}).`,
        clienteId: item.invoice.clienteId,
        facturaId: item.invoice.id,
      };
    }

    if (item.kind === 'REACTIVATION_DUE') {
      const now = nowUtcIso(this.clock);
      // FR-54: marca únicamente aviso_reactivacion_emitido_en sin reactivar implícitamente la suscripción.
      const updated = await this.deps.maintenanceQuery.markSubscriptionReactivationNotified(item.subscription.id, now);
      if (!updated) {
        return {
          estado: 'OMITIDO',
          codigoResultado: 'AVISO_REACTIVACION_EMITIDO',
          detalle: 'El aviso de reactivación ya había sido emitido o la suscripción ya no está SUSPENDIDA.',
          clienteId: item.subscription.clienteId,
          suscripcionId: item.subscription.id,
        };
      }
      await this.publishEvent(
        context.actor,
        AUDIT_ACTIONS.SUBSCRIPTION_REACTIVATION_DUE,
        AUDIT_ENTITIES.SUSCRIPCION,
        item.subscription.id,
        context.ctx,
        {
          after: {
            suscripcionId: item.subscription.id,
            clienteId: item.subscription.clienteId,
            estado: 'SUSPENDIDA',
            fechaReactivacionPrevista: item.subscription.fechaReactivacionPrevista,
            avisoReactivacionEmitidoEn: now,
            responsableUsuarioId: item.subscription.responsableUsuarioId,
          },
          motivo: `Fecha de reactivación prevista (${item.subscription.fechaReactivacionPrevista}) alcanzada; requiere reactivación explícita (FR-54).`,
        },
      );
      return {
        estado: 'EXITOSO',
        codigoResultado: 'AVISO_REACTIVACION_EMITIDO',
        detalle: `Aviso de reactivación emitido para ${item.subscription.clienteNombre} (permanece SUSPENDIDA, FR-54).`,
        clienteId: item.subscription.clienteId,
        suscripcionId: item.subscription.id,
      };
    }

    // EXPIRED_DELEGATION (FR-73)
    const now = nowUtcIso(this.clock);
    const expired = await this.deps.maintenanceQuery.expireDelegation(
      item.delegation.id,
      now,
      DELEGATION_EXPIRATION_REASON,
    );
    if (!expired) {
      return {
        estado: 'OMITIDO',
        codigoResultado: 'DELEGACION_EXPIRADA',
        detalle: 'La delegación ya estaba inactiva.',
        clienteId: item.delegation.clienteId,
      };
    }
    await this.publishEvent(
      context.actor,
      AUDIT_ACTIONS.DELEGATION_EXPIRED,
      AUDIT_ENTITIES.DELEGACION_TEMPORAL,
      item.delegation.id,
      context.ctx,
      {
        before: { activa: true, fechaFin: item.delegation.fechaFin },
        after: {
          activa: false,
          finalizadaEn: now,
          cedenteUsuarioId: item.delegation.cedenteUsuarioId,
          receptorUsuarioId: item.delegation.receptorUsuarioId,
          clienteId: item.delegation.clienteId,
        },
        motivo: DELEGATION_EXPIRATION_REASON,
      },
    );
    return {
      estado: 'EXITOSO',
      codigoResultado: 'DELEGACION_EXPIRADA',
      detalle: `Delegación temporal expirada automáticamente (fecha fin ${item.delegation.fechaFin}, FR-73).`,
      clienteId: item.delegation.clienteId,
    };
  }

  protected override buildSummary(items: readonly BatchTaskItemRecord[]): Record<string, unknown> {
    let facturasVencidas = 0;
    let avisosReactivacion = 0;
    let delegacionesExpiradas = 0;

    for (const item of items) {
      if (item.estado !== 'EXITOSO') continue;
      if (item.codigoResultado === 'FACTURA_MARCADA_VENCIDA') facturasVencidas += 1;
      else if (item.codigoResultado === 'AVISO_REACTIVACION_EMITIDO') avisosReactivacion += 1;
      else if (item.codigoResultado === 'DELEGACION_EXPIRADA') delegacionesExpiradas += 1;
    }

    return {
      facturasVencidas,
      avisosReactivacion,
      delegacionesExpiradas,
    };
  }
}
