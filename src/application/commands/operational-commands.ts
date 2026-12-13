import { AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { parseBusinessDate } from '../../shared/datetime';
import { ConflictError } from '../../shared/errors';
import type { MotivoPausaComando } from '../../shared/operations';
import type { CommunicationControlPublic } from '../../shared/schemas/communications';
import type { RevertReconciliationInput, RevertReconciliationResponse } from '../../shared/schemas/payments';
import type { IDeliveryRepository } from '../communications/ports';
import type { ComunicacionesFacade } from '../facades/comunicaciones-facade';
import type { ConciliacionFacade } from '../facades/conciliacion-facade';
import type { AuthenticatedActor, RequestContext } from '../security/types';
import { COMMAND_MESSAGES, type CommandContext, type CommandUndoHandler, type IAdminCommand } from './admin-command';

function toRequestContext(ctx: CommandContext): RequestContext {
  return {
    requestId: ctx.requestId ?? 'command-internal',
    ipOrigen: ctx.ipOrigen,
    userAgent: null,
  };
}

function toAuthenticatedActor(ctx: CommandContext): AuthenticatedActor {
  return {
    id: ctx.actor.id,
    nombre: ctx.actor.email,
    email: ctx.actor.email,
    rol: ctx.actor.rol,
  };
}

/**
 * Patrón **Command** — `PausarRecordatoriosCommand` (`reversible = true`, `FR-42`, `RB-02`).
 * Pausa recordatorios de una factura a través de `ComunicacionesFacade` y permite revertir
 * la pausa mediante `undo()` dentro de la ventana de 24 h si no hubo cambios posteriores.
 */
export class PausarRecordatoriosCommand implements IAdminCommand<CommunicationControlPublic> {
  readonly commandType = 'PAUSAR_RECORDATORIOS' as const;
  readonly entidadTipo = AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA;
  readonly entidadId: string;
  readonly reversible = true;
  readonly requiresExplicitConfirmation = false;

  constructor(
    private readonly params: {
      facturaId: string;
      motivoPausa: MotivoPausaComando;
      detalle: string;
      fechaRevision?: string | null;
    },
    private readonly comunicaciones: Pick<ComunicacionesFacade, 'pauseInvoiceReminders'>,
    private readonly deliveries: Pick<IDeliveryRepository, 'getCommunicationControl'>,
  ) {
    this.entidadId = params.facturaId;
  }

  async execute(ctx: CommandContext) {
    const before = await this.deliveries.getCommunicationControl(this.params.facturaId);
    const detalleConMotivo = `[${this.params.motivoPausa}] ${this.params.detalle.trim()}`.slice(0, 300);

    const updated = await this.comunicaciones.pauseInvoiceReminders(
      toAuthenticatedActor(ctx),
      this.params.facturaId,
      {
        detalle: detalleConMotivo,
        ...(this.params.fechaRevision ? { fechaRevision: this.params.fechaRevision } : {}),
      },
      toRequestContext(ctx),
    );

    return {
      data: updated,
      beforeSnapshot: {
        recordatoriosPausados: before?.recordatoriosPausados ?? false,
        motivoPausa: before?.motivoPausa ?? null,
        detallePausa: before?.detallePausa ?? null,
        fechaRevision: before?.fechaRevision ?? null,
      },
      afterSnapshot: {
        recordatoriosPausados: updated.recordatoriosPausados,
        motivoPausa: updated.motivoPausa,
        detallePausa: updated.detallePausa,
        updatedAt: updated.updatedAt,
      },
      motivo: detalleConMotivo,
    };
  }
}

/** Handler `undo()` para `PAUSAR_RECORDATORIOS`: reanuda recordatorios si siguen en el estado exacto tras la pausa. */
export function createPauseRemindersUndoHandler(
  comunicaciones: Pick<ComunicacionesFacade, 'resumeInvoiceReminders'>,
  deliveries: Pick<IDeliveryRepository, 'getCommunicationControl' | 'upsertCommunicationControl'>,
): CommandUndoHandler {
  return async (ctx, record, motivoDeshacer) => {
    const current = await deliveries.getCommunicationControl(record.entidadId);
    const expectedUpdatedAt =
      typeof record.afterSnapshot['updatedAt'] === 'string' ? record.afterSnapshot['updatedAt'] : null;

    if (
      current === null ||
      !current.recordatoriosPausados ||
      (expectedUpdatedAt !== null && current.updatedAt !== expectedUpdatedAt)
    ) {
      throw new ConflictError(COMMAND_MESSAGES.UNDO_CONFLICT, {
        details: { rule: 'UNDO_STATE_MISMATCH', facturaId: record.entidadId },
      });
    }

    const wasPausedBefore = record.beforeSnapshot['recordatoriosPausados'] === true;
    if (wasPausedBefore) {
      const restored = await deliveries.upsertCommunicationControl({
        ...current,
        recordatoriosPausados: true,
        motivoPausa:
          (record.beforeSnapshot['motivoPausa'] as typeof current.motivoPausa | null) ?? current.motivoPausa,
        detallePausa:
          typeof record.beforeSnapshot['detallePausa'] === 'string'
            ? record.beforeSnapshot['detallePausa']
            : null,
        fechaRevision:
          typeof record.beforeSnapshot['fechaRevision'] === 'string'
            ? parseBusinessDate(record.beforeSnapshot['fechaRevision'])
            : null,
        updatedAt: ctx.nowUtc,
      });
      return {
        facturaId: record.entidadId,
        recordatoriosPausados: restored.recordatoriosPausados,
      };
    }

    const resumed = await comunicaciones.resumeInvoiceReminders(
      toAuthenticatedActor(ctx),
      record.entidadId,
      { motivo: `Deshacer pausa de recordatorios: ${motivoDeshacer}` },
      toRequestContext(ctx),
    );
    return {
      facturaId: record.entidadId,
      recordatoriosPausados: resumed.recordatoriosPausados,
    };
  };
}

/**
 * Patrón **Command** — `RevertirConciliacionCommand` (`reversible = false`, `requiresExplicitConfirmation = true`).
 * Envuelve `ConciliacionFacade.revertReconciliation(...)` para trazabilidad unificada de comandos.
 */
export class RevertirConciliacionCommand implements IAdminCommand<RevertReconciliationResponse> {
  readonly commandType = 'REVERTIR_CONCILIACION' as const;
  readonly entidadTipo = AUDIT_ENTITIES.CONCILIACION_PAGO;
  readonly entidadId: string;
  readonly reversible = false;
  readonly requiresExplicitConfirmation = true;

  constructor(
    private readonly reconciliationId: string,
    private readonly input: RevertReconciliationInput,
    private readonly idempotencyKey: string | null,
    private readonly conciliacion: Pick<ConciliacionFacade, 'revertReconciliation'>,
  ) {
    this.entidadId = reconciliationId;
  }

  async execute(ctx: CommandContext) {
    const result = await this.conciliacion.revertReconciliation(
      toAuthenticatedActor(ctx),
      this.reconciliationId,
      this.input,
      toRequestContext(ctx),
      this.idempotencyKey,
    );

    return {
      data: result.body,
      beforeSnapshot: { reconciliationId: this.reconciliationId, estado: 'ACTIVA' },
      afterSnapshot: {
        reconciliationId: this.reconciliationId,
        estado: this.input.accion,
        facturaId: result.body.reconciliation.facturaId,
        facturaEstado: result.body.facturaEstadoNuevo,
      },
      motivo: this.input.motivo,
    };
  }
}
