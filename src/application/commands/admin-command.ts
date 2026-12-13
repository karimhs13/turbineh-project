import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import type { RolNombre } from '../../domain/security/roles';
import { addHoursUtc, type BusinessDate, type UtcIsoString } from '../../shared/datetime';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { CommandType } from '../../shared/operations';
import type { IDomainEventBus } from '../events/domain-event';
import type { ICommandLogRepository } from '../operations/ports';

/**
 * Patrón **Command** (`IAdminCommand` + `CommandExecutor`) con trazabilidad en `comandos_ejecutados`
 * y soporte de `undo()` en acciones operativas reversibles (`FR-42`, `NFR-23`).
 */

export interface CommandActor {
  id: string;
  email: string;
  rol: RolNombre;
}

export interface CommandContext {
  actor: CommandActor;
  requestId: string | null;
  ipOrigen: string | null;
  nowUtc: UtcIsoString;
  today: BusinessDate;
}

export interface CommandExecutionResult<TData = unknown> {
  commandId: string;
  commandType: CommandType;
  reversible: boolean;
  undoExpiresAt: UtcIsoString | null;
  data: TData;
}

export interface IAdminCommand<TData = unknown> {
  readonly commandType: CommandType;
  readonly entidadTipo: string;
  readonly entidadId: string;
  readonly reversible: boolean;
  readonly requiresExplicitConfirmation: boolean;
  execute(ctx: CommandContext): Promise<{
    data: TData;
    beforeSnapshot: Record<string, unknown>;
    afterSnapshot: Record<string, unknown>;
    motivo: string | null;
  }>;
  undo?(
    ctx: CommandContext,
    record: { beforeSnapshot: Record<string, unknown>; afterSnapshot: Record<string, unknown> },
    motivoDeshacer: string,
  ): Promise<Record<string, unknown>>;
}

export type CommandUndoHandler = (
  ctx: CommandContext,
  record: {
    entidadTipo: string;
    entidadId: string;
    beforeSnapshot: Record<string, unknown>;
    afterSnapshot: Record<string, unknown>;
  },
  motivoDeshacer: string,
) => Promise<Record<string, unknown>>;

export interface CommandExecutorDeps {
  commandLog: ICommandLogRepository;
  eventBus: IDomainEventBus;
  undoHandlers?: Partial<Record<CommandType, CommandUndoHandler>>;
  idGenerator?: () => string;
}

export const COMMAND_MESSAGES = {
  NOT_FOUND: 'El comando solicitado no existe.',
  IRREVERSIBLE: 'Esta operación tiene impacto legal/contable irreversible y no admite deshacer.',
  ALREADY_UNDONE: 'Este comando ya fue deshecho anteriormente.',
  UNDO_EXPIRED: 'La ventana de 24 horas para deshacer esta operación ha expirado.',
  UNDO_CONFLICT:
    'La entidad fue modificada por otra operación posterior y no puede deshacerse de forma segura.',
  UNDO_NOT_SUPPORTED: 'Este tipo de comando no dispone de mecanismo de reversión.',
} as const;

function parseSnapshot(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback controlado si hubiese JSON malformado.
  }
  return {};
}

export class CommandExecutor {
  private readonly newId: () => string;
  private readonly undoHandlers = new Map<CommandType, CommandUndoHandler>();

  constructor(private readonly deps: CommandExecutorDeps) {
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    if (deps.undoHandlers !== undefined) {
      for (const [type, handler] of Object.entries(deps.undoHandlers)) {
        if (handler !== undefined) {
          this.undoHandlers.set(type as CommandType, handler);
        }
      }
    }
  }

  registerUndoHandler(type: CommandType, handler: CommandUndoHandler): void {
    this.undoHandlers.set(type, handler);
  }

  async execute<TData>(
    command: IAdminCommand<TData>,
    ctx: CommandContext,
  ): Promise<CommandExecutionResult<TData>> {
    const outcome = await command.execute(ctx);
    const commandId = this.newId();
    const undoExpiresAt = command.reversible ? addHoursUtc(ctx.nowUtc, 24) : null;

    await this.deps.commandLog.insertCommandLog({
      id: commandId,
      commandType: command.commandType,
      entidadTipo: command.entidadTipo,
      entidadId: command.entidadId,
      reversible: command.reversible,
      estado: 'EJECUTADO',
      beforeSnapshotJson: JSON.stringify(outcome.beforeSnapshot),
      afterSnapshotJson: JSON.stringify(outcome.afterSnapshot),
      motivo: outcome.motivo,
      ejecutadoPorUsuarioId: ctx.actor.id,
      ejecutadoEn: ctx.nowUtc,
      deshechoPorUsuarioId: null,
      deshechoEn: null,
      motivoDeshacer: null,
      undoExpiresAt,
    });

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.COMMAND_EXECUTED,
      occurredAt: ctx.nowUtc,
      actor: {
        usuarioId: ctx.actor.id,
        email: ctx.actor.email,
        rol: ctx.actor.rol,
      },
      entity: { tipo: AUDIT_ENTITIES.COMANDO_EJECUTADO, id: commandId },
      before: outcome.beforeSnapshot,
      after: {
        commandType: command.commandType,
        entidadTipo: command.entidadTipo,
        entidadId: command.entidadId,
        reversible: command.reversible,
        undoExpiresAt,
        snapshot: outcome.afterSnapshot,
      },
      motivo: outcome.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      commandId,
      commandType: command.commandType,
      reversible: command.reversible,
      undoExpiresAt,
      data: outcome.data,
    };
  }

  async undo(
    commandId: string,
    motivoDeshacer: string,
    ctx: CommandContext,
  ): Promise<{
    commandId: string;
    commandType: CommandType;
    estado: 'DESHECHO';
    restored: Record<string, unknown>;
  }> {
    const record = await this.deps.commandLog.findCommandLogById(commandId);
    if (record === null) {
      throw new NotFoundError(COMMAND_MESSAGES.NOT_FOUND);
    }
    if (!record.reversible) {
      throw new ConflictError(COMMAND_MESSAGES.IRREVERSIBLE, {
        details: { rule: 'COMMAND_IRREVERSIBLE', commandType: record.commandType },
      });
    }
    if (record.estado !== 'EJECUTADO') {
      throw new ConflictError(COMMAND_MESSAGES.ALREADY_UNDONE, {
        details: { rule: 'COMMAND_ALREADY_UNDONE', estado: record.estado },
      });
    }
    if (record.undoExpiresAt === null || ctx.nowUtc > record.undoExpiresAt) {
      throw new ConflictError(COMMAND_MESSAGES.UNDO_EXPIRED, {
        details: { rule: 'COMMAND_UNDO_EXPIRED', undoExpiresAt: record.undoExpiresAt },
      });
    }

    const handler = this.undoHandlers.get(record.commandType);
    if (handler === undefined) {
      throw new ConflictError(COMMAND_MESSAGES.UNDO_NOT_SUPPORTED, {
        details: { rule: 'COMMAND_UNDO_UNSUPPORTED', commandType: record.commandType },
      });
    }

    const beforeSnapshot = parseSnapshot(record.beforeSnapshotJson);
    const afterSnapshot = parseSnapshot(record.afterSnapshotJson);
    const restored = await handler(
      ctx,
      {
        entidadTipo: record.entidadTipo,
        entidadId: record.entidadId,
        beforeSnapshot,
        afterSnapshot,
      },
      motivoDeshacer,
    );

    const marked = await this.deps.commandLog.markCommandUndone({
      id: record.id,
      deshechoPorUsuarioId: ctx.actor.id,
      deshechoEn: ctx.nowUtc,
      motivoDeshacer,
    });
    if (!marked) {
      throw new ConflictError(COMMAND_MESSAGES.ALREADY_UNDONE, {
        details: { rule: 'COMMAND_ALREADY_UNDONE' },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.COMMAND_UNDONE,
      occurredAt: ctx.nowUtc,
      actor: {
        usuarioId: ctx.actor.id,
        email: ctx.actor.email,
        rol: ctx.actor.rol,
      },
      entity: { tipo: AUDIT_ENTITIES.COMANDO_EJECUTADO, id: record.id },
      before: afterSnapshot,
      after: {
        commandType: record.commandType,
        entidadTipo: record.entidadTipo,
        entidadId: record.entidadId,
        estado: 'DESHECHO',
        restored,
      },
      motivo: motivoDeshacer,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      commandId: record.id,
      commandType: record.commandType,
      estado: 'DESHECHO',
      restored,
    };
  }
}
