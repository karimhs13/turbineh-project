import {
  APPROVAL_MESSAGES,
  assertActorCanApprove,
  assertValidApprovalTransition,
  isIrreversibleApprovalOperation,
} from '../../domain/operations/approval-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type { IDomainEventBus } from '../events/domain-event';
import type { ConciliacionFacade } from '../facades/conciliacion-facade';
import type { FacturacionFacade } from '../facades/facturacion-facade';
import type { ApprovalRecord, IOperationsRepository } from '../operations/ports';
import type { AuthenticatedActor, RequestContext } from '../security/types';
import type { IPriceProposalService } from '../subscriptions/proposal-service';
import { COMMAND_MESSAGES, type CommandContext, type CommandUndoHandler, type IAdminCommand } from './admin-command';

export interface ApprovalCommandDelegates {
  operations: IOperationsRepository;
  facturacion: Pick<
    FacturacionFacade,
    'approveInvoice' | 'rejectInvoiceApproval' | 'approveAndEmitCreditNote' | 'rejectCreditNote'
  >;
  proposals: Pick<IPriceProposalService, 'approveProposal' | 'rejectProposal'>;
  conciliacion: Pick<ConciliacionFacade, 'approveBadDebtCase' | 'rejectBadDebtCase'>;
  eventBus: IDomainEventBus;
}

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
 * Patrón **Command** — `AprobarSolicitudCommand` (`reversible = false`, `FR-33`, `FR-42`, `RB-07`).
 * Valida `RB-07`, elegibilidad de aprobador/suplente (`FR-34`), confirmación explícita en acciones
 * irreversibles (`FR-42`) y despacha la aprobación al módulo propietario.
 */
export class AprobarSolicitudCommand implements IAdminCommand<{ solicitudId: string; estado: 'APROBADA' }> {
  readonly commandType = 'APROBAR_SOLICITUD' as const;
  readonly entidadTipo = AUDIT_ENTITIES.SOLICITUD_APROBACION;
  readonly entidadId: string;
  readonly reversible = false;
  readonly requiresExplicitConfirmation: boolean;

  constructor(
    private readonly solicitud: ApprovalRecord,
    private readonly params: {
      expectedVersion: number;
      comentariosResolucion: string | null;
      confirmarIrreversible: boolean;
      umbralAutoaprobacionCents: number;
    },
    private readonly delegates: ApprovalCommandDelegates,
  ) {
    this.entidadId = solicitud.id;
    this.requiresExplicitConfirmation = isIrreversibleApprovalOperation(solicitud.tipoOperacion);
  }

  async execute(ctx: CommandContext) {
    assertValidApprovalTransition(this.solicitud.estado, 'APROBADA');

    if (this.solicitud.version !== this.params.expectedVersion) {
      throw new ConflictError(
        'La solicitud de aprobación fue modificada por otro usuario. Recargue e inténtelo de nuevo.',
        {
          details: {
            rule: 'OPTIMISTIC_LOCK_CONFLICT',
            expectedVersion: this.params.expectedVersion,
            currentVersion: this.solicitud.version,
          },
        },
      );
    }

    const activeDeputies = await this.delegates.operations.findActiveDeputiesOnDate(ctx.today);
    const eligibility = assertActorCanApprove({
      actorId: ctx.actor.id,
      actorRol: ctx.actor.rol,
      solicitanteUsuarioId: this.solicitud.solicitanteUsuarioId,
      aprobadorAsignadoUsuarioId: this.solicitud.aprobadorAsignadoUsuarioId,
      estado: this.solicitud.estado,
      importeMonedaBaseCents: this.solicitud.importeMonedaBaseCents,
      umbralAutoaprobacionCents: this.params.umbralAutoaprobacionCents,
      activeDeputies,
      today: ctx.today,
    });

    if (this.requiresExplicitConfirmation && !this.params.confirmarIrreversible) {
      throw new UnprocessableEntityError(APPROVAL_MESSAGES.REQUIRES_CONFIRMATION, {
        details: {
          rule: 'CONFIRMATION_REQUIRED',
          tipoOperacion: this.solicitud.tipoOperacion,
        },
      });
    }

    const actor = toAuthenticatedActor(ctx);
    const reqCtx = toRequestContext(ctx);
    const comentarios = this.params.comentariosResolucion?.trim() || null;

    switch (this.solicitud.tipoOperacion) {
      case 'FACTURA_DESCUENTO_IMPORTE': {
        const info = await this.delegates.operations.findInvoiceSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('La factura asociada a la solicitud no existe.');
        await this.delegates.facturacion.approveInvoice(
          actor,
          this.solicitud.entidadId,
          { version: info.version, ...(comentarios !== null ? { comentarios } : {}) },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'APROBADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'PROPUESTA_TARIFA': {
        const info = await this.delegates.operations.findProposalSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('La propuesta de tarifa asociada a la solicitud no existe.');
        await this.delegates.proposals.approveProposal(
          actor,
          this.solicitud.entidadId,
          {
            confirmarRegularizacionManual: info.requiereRegularizacion,
            ...(comentarios !== null ? { comentariosEvaluacion: comentarios } : {}),
          },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'APROBADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'FACTURA_RECTIFICATIVA': {
        const info = await this.delegates.operations.findCreditNoteSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('La factura rectificativa asociada a la solicitud no existe.');
        await this.delegates.facturacion.approveAndEmitCreditNote(
          actor,
          this.solicitud.entidadId,
          { version: info.version, ...(comentarios !== null ? { comentarios } : {}) },
          reqCtx,
          null,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'APROBADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'EXPEDIENTE_INCOBRABLE': {
        const info = await this.delegates.operations.findBadDebtSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('El expediente de incobrable asociado a la solicitud no existe.');
        await this.delegates.conciliacion.approveBadDebtCase(
          actor,
          this.solicitud.entidadId,
          {
            version: info.version,
            confirmacionIrreversible: true,
            ...(comentarios !== null ? { comentariosResolucion: comentarios } : {}),
          },
          reqCtx,
          null,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'APROBADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'REGULARIZACION_MANUAL': {
        const applied = await this.delegates.operations.resolveApprovalStrict({
          id: this.solicitud.id,
          expectedVersion: this.params.expectedVersion,
          estado: 'APROBADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        if (!applied) {
          throw new ConflictError('La solicitud fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
            details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
          });
        }
        break;
      }
    }

    await this.delegates.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_APPROVED,
      occurredAt: ctx.nowUtc,
      actor: { usuarioId: ctx.actor.id, email: ctx.actor.email, rol: ctx.actor.rol },
      entity: { tipo: AUDIT_ENTITIES.SOLICITUD_APROBACION, id: this.solicitud.id },
      before: {
        estado: this.solicitud.estado,
        aprobadorAsignadoUsuarioId: this.solicitud.aprobadorAsignadoUsuarioId,
      },
      after: {
        estado: 'APROBADA',
        tipoOperacion: this.solicitud.tipoOperacion,
        entidadTipo: this.solicitud.entidadTipo,
        entidadId: this.solicitud.entidadId,
        clienteId: this.solicitud.clienteId,
        titulo: this.solicitud.titulo,
        solicitanteUsuarioId: this.solicitud.solicitanteUsuarioId,
        resueltoPorUsuarioId: ctx.actor.id,
        resolvedViaDeputy: eligibility.resolvedViaDeputy,
        comentariosResolucion: comentarios,
      },
      motivo: comentarios ?? this.solicitud.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      data: { solicitudId: this.solicitud.id, estado: 'APROBADA' as const },
      beforeSnapshot: { estado: this.solicitud.estado, version: this.solicitud.version },
      afterSnapshot: {
        estado: 'APROBADA',
        resueltoPorUsuarioId: ctx.actor.id,
        resolvedViaDeputy: eligibility.resolvedViaDeputy,
      },
      motivo: comentarios,
    };
  }
}

/**
 * Patrón **Command** — `RechazarSolicitudCommand` (`reversible = false`, `FR-33`).
 */
export class RechazarSolicitudCommand implements IAdminCommand<{ solicitudId: string; estado: 'RECHAZADA' }> {
  readonly commandType = 'RECHAZAR_SOLICITUD' as const;
  readonly entidadTipo = AUDIT_ENTITIES.SOLICITUD_APROBACION;
  readonly entidadId: string;
  readonly reversible = false;
  readonly requiresExplicitConfirmation = false;

  constructor(
    private readonly solicitud: ApprovalRecord,
    private readonly params: {
      expectedVersion: number;
      comentariosResolucion: string;
      umbralAutoaprobacionCents: number;
    },
    private readonly delegates: ApprovalCommandDelegates,
  ) {
    this.entidadId = solicitud.id;
  }

  async execute(ctx: CommandContext) {
    assertValidApprovalTransition(this.solicitud.estado, 'RECHAZADA');

    if (this.solicitud.version !== this.params.expectedVersion) {
      throw new ConflictError(
        'La solicitud de aprobación fue modificada por otro usuario. Recargue e inténtelo de nuevo.',
        {
          details: {
            rule: 'OPTIMISTIC_LOCK_CONFLICT',
            expectedVersion: this.params.expectedVersion,
            currentVersion: this.solicitud.version,
          },
        },
      );
    }

    const activeDeputies = await this.delegates.operations.findActiveDeputiesOnDate(ctx.today);
    // Para rechazar, exigimos ser el aprobador asignado, un suplente vigente o cualquier ADMIN+ si no hay asignado.
    assertActorCanApprove({
      actorId: ctx.actor.id,
      actorRol: ctx.actor.rol,
      // En rechazo no aplica bloqueo RB-07 (rechazar su propia solicitud no concede privilegio económico).
      solicitanteUsuarioId: '__REJECT_BYPASS__',
      aprobadorAsignadoUsuarioId: this.solicitud.aprobadorAsignadoUsuarioId,
      estado: this.solicitud.estado,
      importeMonedaBaseCents: 0,
      umbralAutoaprobacionCents: this.params.umbralAutoaprobacionCents,
      activeDeputies,
      today: ctx.today,
    });

    const actor = toAuthenticatedActor(ctx);
    const reqCtx = toRequestContext(ctx);
    const comentarios = this.params.comentariosResolucion.trim();

    switch (this.solicitud.tipoOperacion) {
      case 'FACTURA_DESCUENTO_IMPORTE': {
        const info = await this.delegates.operations.findInvoiceSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('La factura asociada a la solicitud no existe.');
        await this.delegates.facturacion.rejectInvoiceApproval(
          actor,
          this.solicitud.entidadId,
          { version: info.version, comentarios },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'RECHAZADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'PROPUESTA_TARIFA': {
        await this.delegates.proposals.rejectProposal(
          actor,
          this.solicitud.entidadId,
          { comentariosEvaluacion: comentarios },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'RECHAZADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'FACTURA_RECTIFICATIVA': {
        const info = await this.delegates.operations.findCreditNoteSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('La factura rectificativa asociada a la solicitud no existe.');
        await this.delegates.facturacion.rejectCreditNote(
          actor,
          this.solicitud.entidadId,
          { version: info.version, comentarios },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'RECHAZADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'EXPEDIENTE_INCOBRABLE': {
        const info = await this.delegates.operations.findBadDebtSyncInfo(this.solicitud.entidadId);
        if (info === null) throw new NotFoundError('El expediente de incobrable asociado a la solicitud no existe.');
        await this.delegates.conciliacion.rejectBadDebtCase(
          actor,
          this.solicitud.entidadId,
          { version: info.version, comentariosResolucion: comentarios },
          reqCtx,
        );
        await this.delegates.operations.finalizeApprovalAfterDelegate({
          id: this.solicitud.id,
          estado: 'RECHAZADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        break;
      }
      case 'REGULARIZACION_MANUAL': {
        const applied = await this.delegates.operations.resolveApprovalStrict({
          id: this.solicitud.id,
          expectedVersion: this.params.expectedVersion,
          estado: 'RECHAZADA',
          resueltoPorUsuarioId: ctx.actor.id,
          comentariosResolucion: comentarios,
          fechaResolucion: ctx.nowUtc,
          updatedAt: ctx.nowUtc,
        });
        if (!applied) {
          throw new ConflictError('La solicitud fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
            details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
          });
        }
        break;
      }
    }

    await this.delegates.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_REJECTED,
      occurredAt: ctx.nowUtc,
      actor: { usuarioId: ctx.actor.id, email: ctx.actor.email, rol: ctx.actor.rol },
      entity: { tipo: AUDIT_ENTITIES.SOLICITUD_APROBACION, id: this.solicitud.id },
      before: { estado: this.solicitud.estado },
      after: {
        estado: 'RECHAZADA',
        tipoOperacion: this.solicitud.tipoOperacion,
        entidadTipo: this.solicitud.entidadTipo,
        entidadId: this.solicitud.entidadId,
        clienteId: this.solicitud.clienteId,
        titulo: this.solicitud.titulo,
        solicitanteUsuarioId: this.solicitud.solicitanteUsuarioId,
        resueltoPorUsuarioId: ctx.actor.id,
        comentariosResolucion: comentarios,
      },
      motivo: comentarios,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      data: { solicitudId: this.solicitud.id, estado: 'RECHAZADA' as const },
      beforeSnapshot: { estado: this.solicitud.estado, version: this.solicitud.version },
      afterSnapshot: { estado: 'RECHAZADA', resueltoPorUsuarioId: ctx.actor.id },
      motivo: comentarios,
    };
  }
}

/**
 * Patrón **Command** — `ReasignarAprobacionCommand` (`reversible = true`, `FR-34`, `FR-42`, `NFR-23`).
 * Reasigna el aprobador manteniendo `aprobador_original_usuario_id` y soporta `undo()` si no hubo cambios posteriores.
 */
export class ReasignarAprobacionCommand
  implements IAdminCommand<{ solicitudId: string; nuevoAprobadorUsuarioId: string; version: number }>
{
  readonly commandType = 'REASIGNAR_APROBACION' as const;
  readonly entidadTipo = AUDIT_ENTITIES.SOLICITUD_APROBACION;
  readonly entidadId: string;
  readonly reversible = true;
  readonly requiresExplicitConfirmation = false;

  constructor(
    private readonly solicitud: ApprovalRecord,
    private readonly params: {
      expectedVersion: number;
      nuevoAprobadorUsuarioId: string;
      motivo: string;
    },
    private readonly operations: IOperationsRepository,
    private readonly eventBus: IDomainEventBus,
  ) {
    this.entidadId = solicitud.id;
  }

  async execute(ctx: CommandContext) {
    if (this.solicitud.estado !== 'PENDIENTE') {
      throw new UnprocessableEntityError(APPROVAL_MESSAGES.NOT_PENDING, {
        details: { rule: 'APPROVAL_NOT_PENDING', estado: this.solicitud.estado },
      });
    }
    if (this.solicitud.version !== this.params.expectedVersion) {
      throw new ConflictError(
        'La solicitud de aprobación fue modificada por otro usuario. Recargue e inténtelo de nuevo.',
        {
          details: {
            rule: 'OPTIMISTIC_LOCK_CONFLICT',
            expectedVersion: this.params.expectedVersion,
            currentVersion: this.solicitud.version,
          },
        },
      );
    }

    const users = await this.operations.findUsersByIds([this.params.nuevoAprobadorUsuarioId]);
    const target = users.get(this.params.nuevoAprobadorUsuarioId);
    if (target === undefined || !target.activo || (target.rol !== 'ADMINISTRADOR' && target.rol !== 'SUPERADMINISTRADOR')) {
      throw new UnprocessableEntityError(APPROVAL_MESSAGES.INVALID_ASSIGNEE_ROLE, {
        details: { rule: 'INVALID_ASSIGNEE_ROLE', nuevoAprobadorUsuarioId: this.params.nuevoAprobadorUsuarioId },
      });
    }

    if (this.solicitud.aprobadorAsignadoUsuarioId === this.params.nuevoAprobadorUsuarioId) {
      throw new UnprocessableEntityError('La solicitud ya está asignada a ese aprobador.', {
        details: { rule: 'SAME_APPROVER' },
      });
    }

    const aprobadorOriginalUsuarioId =
      this.solicitud.aprobadorOriginalUsuarioId ?? this.solicitud.aprobadorAsignadoUsuarioId;
    const aprobadorAnteriorUsuarioId = this.solicitud.aprobadorAsignadoUsuarioId;

    const updated = await this.operations.reassignApproval({
      id: this.solicitud.id,
      expectedVersion: this.params.expectedVersion,
      nuevoAprobadorUsuarioId: this.params.nuevoAprobadorUsuarioId,
      aprobadorOriginalUsuarioId,
      updatedAt: ctx.nowUtc,
    });
    if (updated === null) {
      throw new ConflictError('La solicitud fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_REASSIGNED,
      occurredAt: ctx.nowUtc,
      actor: { usuarioId: ctx.actor.id, email: ctx.actor.email, rol: ctx.actor.rol },
      entity: { tipo: AUDIT_ENTITIES.SOLICITUD_APROBACION, id: this.solicitud.id },
      before: {
        aprobadorAsignadoUsuarioId: aprobadorAnteriorUsuarioId,
        aprobadorOriginalUsuarioId: this.solicitud.aprobadorOriginalUsuarioId,
        version: this.solicitud.version,
      },
      after: {
        aprobadorOriginalUsuarioId,
        aprobadorAnteriorUsuarioId,
        nuevoAprobadorUsuarioId: this.params.nuevoAprobadorUsuarioId,
        titulo: this.solicitud.titulo,
        clienteId: this.solicitud.clienteId,
        fechaReasignacion: ctx.nowUtc,
        version: updated.version,
      },
      motivo: this.params.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      data: {
        solicitudId: this.solicitud.id,
        nuevoAprobadorUsuarioId: this.params.nuevoAprobadorUsuarioId,
        version: updated.version,
      },
      beforeSnapshot: {
        aprobadorAsignadoUsuarioId: aprobadorAnteriorUsuarioId,
        aprobadorOriginalUsuarioId: this.solicitud.aprobadorOriginalUsuarioId,
        version: this.solicitud.version,
      },
      afterSnapshot: {
        aprobadorAsignadoUsuarioId: this.params.nuevoAprobadorUsuarioId,
        aprobadorOriginalUsuarioId,
        version: updated.version,
      },
      motivo: this.params.motivo,
    };
  }
}

/** Handler `undo()` para `REASIGNAR_APROBACION` (restaura el aprobador previo si sigue `PENDIENTE` sin cambios posteriores). */
export function createReassignApprovalUndoHandler(
  operations: IOperationsRepository,
  eventBus: IDomainEventBus,
): CommandUndoHandler {
  return async (ctx, record, motivoDeshacer) => {
    const current = await operations.findApprovalById(record.entidadId);
    if (current === null) {
      throw new NotFoundError('La solicitud de aprobación asociada ya no existe.');
    }
    const expectedVersion = typeof record.afterSnapshot['version'] === 'number' ? record.afterSnapshot['version'] : null;
    const expectedAssignee =
      typeof record.afterSnapshot['aprobadorAsignadoUsuarioId'] === 'string'
        ? record.afterSnapshot['aprobadorAsignadoUsuarioId']
        : null;

    if (
      current.estado !== 'PENDIENTE' ||
      expectedVersion === null ||
      current.version !== expectedVersion ||
      current.aprobadorAsignadoUsuarioId !== expectedAssignee
    ) {
      throw new ConflictError(COMMAND_MESSAGES.UNDO_CONFLICT, {
        details: { rule: 'UNDO_STATE_MISMATCH', currentEstado: current.estado, currentVersion: current.version },
      });
    }

    const previousAssignee =
      typeof record.beforeSnapshot['aprobadorAsignadoUsuarioId'] === 'string'
        ? record.beforeSnapshot['aprobadorAsignadoUsuarioId']
        : null;
    const previousOriginal =
      typeof record.beforeSnapshot['aprobadorOriginalUsuarioId'] === 'string'
        ? record.beforeSnapshot['aprobadorOriginalUsuarioId']
        : null;

    const restored = await operations.reassignApproval({
      id: current.id,
      expectedVersion: current.version,
      nuevoAprobadorUsuarioId: previousAssignee,
      aprobadorOriginalUsuarioId: previousOriginal,
      updatedAt: ctx.nowUtc,
    });
    if (restored === null) {
      throw new ConflictError(COMMAND_MESSAGES.UNDO_CONFLICT, {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_REASSIGNED,
      occurredAt: ctx.nowUtc,
      actor: { usuarioId: ctx.actor.id, email: ctx.actor.email, rol: ctx.actor.rol },
      entity: { tipo: AUDIT_ENTITIES.SOLICITUD_APROBACION, id: current.id },
      before: { aprobadorAsignadoUsuarioId: current.aprobadorAsignadoUsuarioId, version: current.version },
      after: {
        aprobadorOriginalUsuarioId: previousOriginal,
        aprobadorAnteriorUsuarioId: current.aprobadorAsignadoUsuarioId,
        nuevoAprobadorUsuarioId: previousAssignee,
        titulo: current.titulo,
        clienteId: current.clienteId,
        revertidoPorUndo: true,
        version: restored.version,
      },
      motivo: `Deshacer reasignación: ${motivoDeshacer}`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      solicitudId: restored.id,
      aprobadorAsignadoUsuarioId: restored.aprobadorAsignadoUsuarioId,
      version: restored.version,
    };
  };
}
