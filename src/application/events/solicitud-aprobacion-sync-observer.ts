import { AUDIT_ACTIONS } from '../../domain/security/audit-actions';
import type { IApprovalSyncStore, NewApprovalRecord } from '../operations/ports';
import type { DomainEvent, IDomainEventObserver } from './domain-event';

/** Datos mínimos para avisar al aprobador de una nueva `SolicitudAprobacion` (`FR-33`, `FR-65`). */
export interface ApprovalRequestedNotice {
  solicitudId: string;
  aprobadorAsignadoUsuarioId: string | null;
  clienteId: string;
  titulo: string;
  motivo: string;
  occurredAt: string;
}

/** Colaborador que entrega el aviso de nueva solicitud (implementado por `NotificacionInternaObserver`). */
export interface IApprovalRequestNotifier {
  notifyApprovalRequested(notice: ApprovalRequestedNotice): Promise<void>;
}

const SUPPORTED_EVENTS: ReadonlySet<string> = new Set<string>([
  AUDIT_ACTIONS.INVOICE_APPROVAL_REQUESTED,
  AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_CREATED,
  AUDIT_ACTIONS.CREDIT_NOTE_REQUESTED,
  AUDIT_ACTIONS.BAD_DEBT_REQUESTED,
  AUDIT_ACTIONS.INVOICE_APPROVED,
  AUDIT_ACTIONS.INVOICE_APPROVAL_REJECTED,
  AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_APPROVED,
  AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_REJECTED,
  AUDIT_ACTIONS.CREDIT_NOTE_EMITTED,
  AUDIT_ACTIONS.CREDIT_NOTE_REJECTED,
  AUDIT_ACTIONS.BAD_DEBT_APPROVED,
  AUDIT_ACTIONS.BAD_DEBT_REJECTED,
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Patrón **Observer** (`SolicitudAprobacionSyncObserver`) suscrito a `DomainEventBus`.
 *
 * Mantiene sincronizada automáticamente la bandeja unificada `solicitudes_aprobacion` con los
 * flujos de aprobación existentes de `SLICE-04` (propuestas de tarifa), `SLICE-05` (facturas),
 * `SLICE-06` (rectificativas) y `SLICE-09` (incobrables), sin alterar ni acoplar sus servicios.
 */
export class SolicitudAprobacionSyncObserver implements IDomainEventObserver {
  readonly name = 'SolicitudAprobacionSyncObserver';

  constructor(
    private readonly store: IApprovalSyncStore,
    private readonly notifier: IApprovalRequestNotifier | null = null,
    private readonly idGenerator: () => string = () => crypto.randomUUID(),
  ) {}

  /**
   * Crea la `SolicitudAprobacion` espejo y, solo si es nueva, avisa al aprobador asignado o a la
   * bandeja de administración (`FR-33`, `FR-65`). El aviso no se republica en el bus: el hecho ya
   * quedó auditado con el evento de origen (`INVOICE_APPROVAL_REQUESTED`, `CREDIT_NOTE_REQUESTED`, …).
   */
  private async createMirror(record: NewApprovalRecord, event: DomainEvent): Promise<void> {
    const created = await this.store.createApprovalIfNotExists(record);
    if (!created || this.notifier === null) return;
    await this.notifier.notifyApprovalRequested({
      solicitudId: record.id,
      aprobadorAsignadoUsuarioId: record.aprobadorAsignadoUsuarioId,
      clienteId: record.clienteId,
      titulo: record.titulo,
      motivo: record.motivo,
      occurredAt: event.occurredAt,
    });
  }

  supports(eventType: string): boolean {
    return SUPPORTED_EVENTS.has(eventType);
  }

  async handle(event: DomainEvent): Promise<void> {
    const entityId = event.entity.id;
    if (entityId === null) return;
    const after = asRecord(event.after);
    const solicitanteId = event.actor?.usuarioId ?? null;

    switch (event.type) {
      case AUDIT_ACTIONS.INVOICE_APPROVAL_REQUESTED: {
        if (solicitanteId === null) return;
        const info = await this.store.findInvoiceSyncInfo(entityId);
        if (info === null) return;
        const defaultApprover = await this.store.findDefaultApproverUserId();
        const assignedApprover = defaultApprover !== null && defaultApprover !== solicitanteId ? defaultApprover : null;
        await this.createMirror({
          id: this.idGenerator(),
          tipoOperacion: 'FACTURA_DESCUENTO_IMPORTE',
          entidadTipo: 'FACTURA',
          entidadId: info.id,
          clienteId: info.clienteId,
          titulo: `Aprobación de factura ${info.numeroFactura ?? info.id.slice(0, 8)} — ${info.clienteNombre}`,
          motivo: event.motivo ?? 'Factura pendiente de aprobación por descuento o importe elevado.',
          importeCents: info.importeTotalCents,
          divisa: info.divisa,
          importeMonedaBaseCents: info.importeMonedaBaseCents,
          monedaBaseSnapshot: info.monedaBaseSnapshot,
          payloadJson: JSON.stringify({ entityVersion: info.version }),
          estado: 'PENDIENTE',
          solicitanteUsuarioId: solicitanteId,
          aprobadorAsignadoUsuarioId: assignedApprover,
          aprobadorOriginalUsuarioId: assignedApprover,
          fechaSolicitud: event.occurredAt,
          version: 1,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
        }, event);
        return;
      }

      case AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_CREATED: {
        if (solicitanteId === null) return;
        const info = await this.store.findProposalSyncInfo(entityId);
        if (info === null) return;
        const defaultApprover = await this.store.findDefaultApproverUserId();
        const assignedApprover = defaultApprover !== null && defaultApprover !== solicitanteId ? defaultApprover : null;
        await this.createMirror({
          id: this.idGenerator(),
          tipoOperacion: 'PROPUESTA_TARIFA',
          entidadTipo: 'PROPUESTA_AJUSTE',
          entidadId: info.id,
          clienteId: info.clienteId,
          titulo: `Propuesta de ajuste de tarifa — ${info.clienteNombre}`,
          motivo: event.motivo ?? info.motivo,
          importeCents: info.importePropuestoCents,
          divisa: info.divisa,
          importeMonedaBaseCents: info.importePropuestoCents,
          monedaBaseSnapshot: info.divisa,
          payloadJson: JSON.stringify({
            suscripcionId: info.suscripcionId,
            requiereRegularizacion: info.requiereRegularizacion,
          }),
          estado: 'PENDIENTE',
          solicitanteUsuarioId: solicitanteId,
          aprobadorAsignadoUsuarioId: assignedApprover,
          aprobadorOriginalUsuarioId: assignedApprover,
          fechaSolicitud: event.occurredAt,
          version: 1,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
        }, event);
        return;
      }

      case AUDIT_ACTIONS.CREDIT_NOTE_REQUESTED: {
        if (solicitanteId === null) return;
        const info = await this.store.findCreditNoteSyncInfo(entityId);
        if (info === null) return;
        const defaultApprover = await this.store.findDefaultApproverUserId();
        const assignedApprover = defaultApprover !== null && defaultApprover !== solicitanteId ? defaultApprover : null;
        await this.createMirror({
          id: this.idGenerator(),
          tipoOperacion: 'FACTURA_RECTIFICATIVA',
          entidadTipo: 'FACTURA_RECTIFICATIVA',
          entidadId: info.id,
          clienteId: info.clienteId,
          titulo: `Factura rectificativa (${info.tipoRectificacion.toLowerCase()}) — ${info.clienteNombre}`,
          motivo: event.motivo ?? info.motivo,
          importeCents: info.importeRectificacionCents,
          divisa: info.divisa,
          importeMonedaBaseCents: info.importeMonedaBaseCents,
          monedaBaseSnapshot: info.monedaBaseSnapshot,
          payloadJson: JSON.stringify({
            facturaOriginalId: info.facturaOriginalId,
            tipoRectificacion: info.tipoRectificacion,
            entityVersion: info.version,
          }),
          estado: 'PENDIENTE',
          solicitanteUsuarioId: solicitanteId,
          aprobadorAsignadoUsuarioId: assignedApprover,
          aprobadorOriginalUsuarioId: assignedApprover,
          fechaSolicitud: event.occurredAt,
          version: 1,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
        }, event);
        return;
      }

      case AUDIT_ACTIONS.BAD_DEBT_REQUESTED: {
        if (solicitanteId === null) return;
        const info = await this.store.findBadDebtSyncInfo(entityId);
        if (info === null) return;
        const defaultApprover = await this.store.findDefaultApproverUserId();
        const assignedApprover = defaultApprover !== null && defaultApprover !== solicitanteId ? defaultApprover : null;
        await this.createMirror({
          id: this.idGenerator(),
          tipoOperacion: 'EXPEDIENTE_INCOBRABLE',
          entidadTipo: 'EXPEDIENTE_INCOBRABLE',
          entidadId: info.id,
          clienteId: info.clienteId,
          titulo: `Expediente de deuda incobrable — ${info.clienteNombre}`,
          motivo: event.motivo ?? info.justificacion,
          importeCents: info.importeIncobrableCents,
          divisa: info.divisa,
          importeMonedaBaseCents: info.importeMonedaBaseCents,
          monedaBaseSnapshot: info.monedaBaseSnapshot,
          payloadJson: JSON.stringify({ facturaId: info.facturaId, entityVersion: info.version }),
          estado: 'PENDIENTE',
          solicitanteUsuarioId: solicitanteId,
          aprobadorAsignadoUsuarioId: assignedApprover,
          aprobadorOriginalUsuarioId: assignedApprover,
          fechaSolicitud: event.occurredAt,
          version: 1,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
        }, event);
        return;
      }

      case AUDIT_ACTIONS.INVOICE_APPROVED:
      case AUDIT_ACTIONS.INVOICE_APPROVAL_REJECTED:
        await this.store.syncPendingApprovalResolution({
          entidadTipo: 'FACTURA',
          entidadId: entityId,
          estado: event.type === AUDIT_ACTIONS.INVOICE_APPROVED ? 'APROBADA' : 'RECHAZADA',
          resueltoPorUsuarioId: event.actor?.usuarioId ?? null,
          comentariosResolucion: event.motivo ?? (after ? asString(after, 'comentarios') : null),
          fechaResolucion: event.occurredAt,
          updatedAt: event.occurredAt,
        });
        return;

      case AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_APPROVED:
      case AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_REJECTED:
        await this.store.syncPendingApprovalResolution({
          entidadTipo: 'PROPUESTA_AJUSTE',
          entidadId: entityId,
          estado: event.type === AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_APPROVED ? 'APROBADA' : 'RECHAZADA',
          resueltoPorUsuarioId: event.actor?.usuarioId ?? null,
          comentariosResolucion: event.motivo ?? null,
          fechaResolucion: event.occurredAt,
          updatedAt: event.occurredAt,
        });
        return;

      case AUDIT_ACTIONS.CREDIT_NOTE_EMITTED:
      case AUDIT_ACTIONS.CREDIT_NOTE_REJECTED:
        await this.store.syncPendingApprovalResolution({
          entidadTipo: 'FACTURA_RECTIFICATIVA',
          entidadId: entityId,
          estado: event.type === AUDIT_ACTIONS.CREDIT_NOTE_EMITTED ? 'APROBADA' : 'RECHAZADA',
          resueltoPorUsuarioId: event.actor?.usuarioId ?? null,
          comentariosResolucion: event.motivo ?? null,
          fechaResolucion: event.occurredAt,
          updatedAt: event.occurredAt,
        });
        return;

      case AUDIT_ACTIONS.BAD_DEBT_APPROVED:
      case AUDIT_ACTIONS.BAD_DEBT_REJECTED:
        await this.store.syncPendingApprovalResolution({
          entidadTipo: 'EXPEDIENTE_INCOBRABLE',
          entidadId: entityId,
          estado: event.type === AUDIT_ACTIONS.BAD_DEBT_APPROVED ? 'APROBADA' : 'RECHAZADA',
          resueltoPorUsuarioId: event.actor?.usuarioId ?? null,
          comentariosResolucion: event.motivo ?? null,
          fechaResolucion: event.occurredAt,
          updatedAt: event.occurredAt,
        });
        return;
    }
  }
}
