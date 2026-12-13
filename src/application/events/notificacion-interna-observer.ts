import { resolveNotificationDelivery } from '../../domain/operations/notification-rules';
import { AUDIT_ACTIONS } from '../../domain/security/audit-actions';
import { nowUtcIso } from '../../shared/datetime';
import type {
  CanalNotificacion,
  DestinatarioNotificacion,
  EntidadNotificacion,
  TipoNotificacion,
} from '../../shared/operations';
import type { PrioridadIncidencia } from '../../shared/payments';
import type { INotificationStore } from '../operations/ports';
import type { DomainEvent, IDomainEventObserver } from './domain-event';
import type { ApprovalRequestedNotice, IApprovalRequestNotifier } from './solicitud-aprobacion-sync-observer';

const SUPPORTED_EVENTS: ReadonlySet<string> = new Set<string>([
  AUDIT_ACTIONS.PAYMENT_AMBIGUOUS_DETECTED,
  AUDIT_ACTIONS.PAYMENT_DISCREPANCY_DETECTED,
  AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED,
  AUDIT_ACTIONS.BATCH_ITEM_FAILED,
  AUDIT_ACTIONS.INCIDENT_CREATED,
  AUDIT_ACTIONS.APPROVAL_REQUESTED,
  AUDIT_ACTIONS.APPROVAL_REASSIGNED,
  AUDIT_ACTIONS.APPROVAL_APPROVED,
  AUDIT_ACTIONS.APPROVAL_REJECTED,
  AUDIT_ACTIONS.COMMENT_MENTION_CREATED,
  AUDIT_ACTIONS.SUBSCRIPTION_REACTIVATION_DUE,
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function asPriority(value: unknown, fallback: PrioridadIncidencia): PrioridadIncidencia {
  if (value === 'BAJA' || value === 'MEDIA' || value === 'ALTA') return value;
  return fallback;
}

/**
 * Patrón **Observer** (`NotificacionInternaObserver`) suscrito a `DomainEventBus`
 * (`FR-27`, `FR-65`, `NFR-40`, `RB-25`, `Q-09`).
 *
 * Crea notificaciones internas deduplicadas respetando `PreferenciaNotificacionUsuario`
 * (`TIEMPO_REAL` vs `RESUMEN_DIARIO` y silenciado solo en `INFORMATIVA`) sin interrumpir
 * jamás el flujo emisor.
 */
export class NotificacionInternaObserver implements IDomainEventObserver, IApprovalRequestNotifier {
  readonly name = 'NotificacionInternaObserver';

  constructor(
    private readonly store: INotificationStore,
    private readonly idGenerator: () => string = () => crypto.randomUUID(),
  ) {}

  supports(eventType: string): boolean {
    return SUPPORTED_EVENTS.has(eventType);
  }

  private async emitNotification(input: {
    destinatarioUsuarioId: string | null;
    destinatarioTipo: DestinatarioNotificacion;
    tipo: TipoNotificacion;
    categoriaEvento: string;
    defaultCanal?: CanalNotificacion;
    prioridad: PrioridadIncidencia;
    titulo: string;
    mensaje: string;
    claveDeduplicacion: string | null;
    entidadTipo: EntidadNotificacion | null;
    entidadId: string | null;
    clienteId: string | null;
    enlaceRuta: string | null;
    occurredAt: string;
  }): Promise<void> {
    let canal: CanalNotificacion = input.defaultCanal ?? 'TIEMPO_REAL';
    if (input.destinatarioUsuarioId !== null) {
      const pref = await this.store.findUserPreference(input.destinatarioUsuarioId, input.tipo);
      const decision = resolveNotificationDelivery({
        tipo: input.tipo,
        defaultCanal: canal,
        preference: pref,
      });
      if (!decision.deliver) return;
      canal = decision.canal;
    }

    await this.store.createNotificationIfNotExists({
      id: this.idGenerator(),
      destinatarioUsuarioId: input.destinatarioTipo === 'BANDEJA_ADMINISTRACION' ? null : input.destinatarioUsuarioId,
      destinatarioTipo: input.destinatarioTipo,
      tipo: input.tipo,
      categoriaEvento: input.categoriaEvento,
      canal,
      prioridad: input.prioridad,
      estado: 'PENDIENTE',
      titulo: input.titulo.slice(0, 160),
      mensaje: input.mensaje.slice(0, 600),
      claveDeduplicacion: input.claveDeduplicacion,
      reglaAlertaId: null,
      entidadTipo: input.entidadTipo,
      entidadId: input.entidadId,
      clienteId: input.clienteId,
      enlaceRuta: input.enlaceRuta,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    });
  }

  /**
   * Las notificaciones internas son un efecto secundario no crítico: cualquier fallo al crearlas se
   * registra en un log JSON estructurado y nunca interrumpe el flujo emisor (`FR-65`, `NFR-40`).
   */
  async handle(event: DomainEvent): Promise<void> {
    try {
      await this.handleEvent(event);
    } catch (error) {
      this.logFailure(event.type, event.entity.id, event.context.requestId, error);
    }
  }

  /**
   * Aviso de nueva `SolicitudAprobacion` creada por `SolicitudAprobacionSyncObserver`
   * (`IApprovalRequestNotifier`). Igual que `handle`, nunca interrumpe el flujo emisor.
   */
  async notifyApprovalRequested(notice: ApprovalRequestedNotice): Promise<void> {
    try {
      await this.deliverApprovalRequested(notice);
    } catch (error) {
      this.logFailure('APPROVAL_REQUESTED', notice.solicitudId, null, error);
    }
  }

  private async deliverApprovalRequested(notice: {
    solicitudId: string;
    aprobadorAsignadoUsuarioId: string | null;
    clienteId: string | null;
    titulo: string;
    motivo: string | null;
    occurredAt: string;
  }): Promise<void> {
    const aprobadorId = notice.aprobadorAsignadoUsuarioId;
    await this.emitNotification({
      destinatarioUsuarioId: aprobadorId,
      destinatarioTipo: aprobadorId !== null ? 'USUARIO' : 'BANDEJA_ADMINISTRACION',
      tipo: 'ALERTA',
      categoriaEvento: 'APROBACION_SOLICITADA',
      prioridad: 'MEDIA',
      titulo: `Pendiente de aprobación: ${notice.titulo}`,
      mensaje: notice.motivo ?? 'Se ha registrado una solicitud que requiere revisión y aprobación.',
      claveDeduplicacion: `APPROVAL_REQ:${notice.solicitudId}`,
      entidadTipo: 'SOLICITUD_APROBACION',
      entidadId: notice.solicitudId,
      clienteId: notice.clienteId,
      enlaceRuta: '/trabajo-diario?tab=aprobaciones',
      occurredAt: notice.occurredAt,
    });
  }

  private logFailure(eventType: string, entityId: string | null, requestId: string | null, error: unknown): void {
    console.error(
      JSON.stringify({
        timestamp: nowUtcIso(),
        level: 'error',
        event: 'notifications.observer_failed',
        observer: this.name,
        eventType,
        entityId,
        requestId,
        message: error instanceof Error ? error.message : 'Error desconocido',
      }),
    );
  }

  private async handleEvent(event: DomainEvent): Promise<void> {
    const after = asRecord(event.after);
    if (after === null) return;

    switch (event.type) {
      case AUDIT_ACTIONS.PAYMENT_AMBIGUOUS_DETECTED: {
        const eventoId = event.entity.id;
        if (eventoId === null) return;
        const enrutamiento = asString(after, 'enrutamientoAlerta');
        const responsableId = asString(after, 'responsableAlertaUsuarioId');
        const isPortfolio = enrutamiento === 'RESPONSABLE_CARTERA' && responsableId !== null;
        await this.emitNotification({
          destinatarioUsuarioId: isPortfolio ? responsableId : null,
          destinatarioTipo: isPortfolio ? 'RESPONSABLE_CARTERA' : 'BANDEJA_ADMINISTRACION',
          tipo: 'ALERTA',
          categoriaEvento: 'COBRO_AMBIGUO',
          prioridad: 'ALTA',
          titulo: 'Cobro ambiguo pendiente de conciliación manual',
          mensaje:
            event.motivo ??
            'Se ha recibido un cobro que no pudo conciliarse automáticamente y requiere revisión manual (Q-09).',
          claveDeduplicacion: `PAYMENT_AMBIGUOUS:${eventoId}`,
          entidadTipo: 'EVENTO_COBRO',
          entidadId: eventoId,
          clienteId: asString(after, 'clienteId'),
          enlaceRuta: `/cobros/${eventoId}`,
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.PAYMENT_DISCREPANCY_DETECTED: {
        const eventoId = asString(after, 'eventoCobroId') ?? event.entity.id;
        if (eventoId === null) return;
        const clienteId = asString(after, 'clienteId');
        const responsableId =
          asString(after, 'responsableAlertaUsuarioId') ??
          (clienteId !== null ? await this.store.findClientResponsibleUserId(clienteId) : null);
        const tipo = asString(after, 'tipo') ?? 'DISCREPANCIA';
        await this.emitNotification({
          destinatarioUsuarioId: responsableId,
          destinatarioTipo: responsableId !== null ? 'RESPONSABLE_CARTERA' : 'BANDEJA_ADMINISTRACION',
          tipo: 'INCIDENCIA',
          categoriaEvento: 'DISCREPANCIA_COBRO',
          prioridad: 'ALTA',
          titulo: `Discrepancia de cobro detectada (${tipo})`,
          mensaje: event.motivo ?? 'El cobro presenta una diferencia de importe frente a la factura asociada.',
          claveDeduplicacion: `PAYMENT_DISCREPANCY:${event.entity.id ?? eventoId}`,
          entidadTipo: 'EVENTO_COBRO',
          entidadId: eventoId,
          clienteId,
          enlaceRuta: `/cobros/${eventoId}`,
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED: {
        if (after['esPrueba'] === true) return;
        const facturaId = asString(after, 'facturaId');
        if (facturaId === null) return;
        const clienteId = asString(after, 'clienteId') ?? (await this.store.findInvoiceClientId(facturaId));
        const responsableId = clienteId !== null ? await this.store.findClientResponsibleUserId(clienteId) : null;
        const destinatario = asString(after, 'destinatario') ?? 'contacto de facturación';
        await this.emitNotification({
          destinatarioUsuarioId: responsableId,
          destinatarioTipo: responsableId !== null ? 'RESPONSABLE_CARTERA' : 'BANDEJA_ADMINISTRACION',
          tipo: 'INCIDENCIA',
          categoriaEvento: 'REBOTE_EMAIL',
          prioridad: 'ALTA',
          titulo: `Rebote permanente de correo (${destinatario})`,
          mensaje: `El envío de factura hacia ${destinatario} ha rebotado de forma permanente. Revise los contactos y reanude el envío.`,
          claveDeduplicacion: `EMAIL_BOUNCE:${facturaId}`,
          entidadTipo: 'FACTURA',
          entidadId: facturaId,
          clienteId,
          enlaceRuta: `/facturacion/${facturaId}`,
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.BATCH_ITEM_FAILED: {
        const clienteId = asString(after, 'clienteId');
        const facturaId = asString(after, 'facturaId');
        const claveElemento = asString(after, 'claveElemento') ?? event.entity.id ?? this.idGenerator();
        const tipoProceso = asString(after, 'tipoProceso') ?? 'BATCH';
        await this.emitNotification({
          destinatarioUsuarioId: null,
          destinatarioTipo: 'BANDEJA_ADMINISTRACION',
          tipo: 'INCIDENCIA',
          categoriaEvento: 'BATCH_ERROR',
          prioridad: 'ALTA',
          titulo: `Error aislado en tarea batch (${tipoProceso})`,
          mensaje: asString(after, 'detalle') ?? event.motivo ?? 'Un elemento falló durante la ejecución automática.',
          claveDeduplicacion: `BATCH_FAIL:${claveElemento}`,
          entidadTipo: facturaId !== null ? 'FACTURA' : 'TAREA_BATCH',
          entidadId: facturaId ?? event.entity.id,
          clienteId,
          enlaceRuta: facturaId !== null ? `/facturacion/${facturaId}` : '/automatizacion',
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.INCIDENT_CREATED: {
        const incidentId = event.entity.id;
        if (incidentId === null) return;
        const clienteId = asString(after, 'clienteId');
        const facturaId = asString(after, 'facturaId');
        const responsableId =
          asString(after, 'asignadoAUsuarioId') ??
          (clienteId !== null ? await this.store.findClientResponsibleUserId(clienteId) : null);
        await this.emitNotification({
          destinatarioUsuarioId: responsableId,
          destinatarioTipo: responsableId !== null ? 'RESPONSABLE_CARTERA' : 'BANDEJA_ADMINISTRACION',
          tipo: 'INCIDENCIA',
          categoriaEvento: 'INCIDENCIA_ABIERTA',
          prioridad: asPriority(after['prioridad'], 'MEDIA'),
          titulo: asString(after, 'titulo') ?? 'Nueva incidencia de facturación',
          mensaje: event.motivo ?? 'Se ha abierto una nueva incidencia de facturación que requiere atención.',
          claveDeduplicacion: `INCIDENT:${incidentId}`,
          entidadTipo: 'INCIDENCIA',
          entidadId: incidentId,
          clienteId,
          enlaceRuta: facturaId !== null ? `/facturacion/${facturaId}` : '/cobros',
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.APPROVAL_REQUESTED: {
        const solicitudId = event.entity.id;
        if (solicitudId === null) return;
        await this.deliverApprovalRequested({
          solicitudId,
          aprobadorAsignadoUsuarioId: asString(after, 'aprobadorAsignadoUsuarioId'),
          clienteId: asString(after, 'clienteId'),
          titulo: asString(after, 'titulo') ?? 'Nueva solicitud de aprobación',
          motivo: event.motivo ?? null,
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.APPROVAL_REASSIGNED: {
        const solicitudId = event.entity.id;
        const nuevoAprobadorId = asString(after, 'nuevoAprobadorUsuarioId');
        if (solicitudId === null || nuevoAprobadorId === null) return;
        const titulo = asString(after, 'titulo') ?? 'Solicitud de aprobación';
        await this.emitNotification({
          destinatarioUsuarioId: nuevoAprobadorId,
          destinatarioTipo: 'USUARIO',
          tipo: 'ALERTA',
          categoriaEvento: 'APROBACION_REASIGNADA',
          prioridad: 'MEDIA',
          titulo: `Aprobación asignada: ${titulo}`,
          mensaje: event.motivo ?? 'Se te ha reasignado una solicitud de aprobación pendiente.',
          claveDeduplicacion: `APPROVAL_REASSIGN:${solicitudId}:${nuevoAprobadorId}:${event.occurredAt}`,
          entidadTipo: 'SOLICITUD_APROBACION',
          entidadId: solicitudId,
          clienteId: asString(after, 'clienteId'),
          enlaceRuta: '/trabajo-diario?tab=aprobaciones',
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.APPROVAL_APPROVED:
      case AUDIT_ACTIONS.APPROVAL_REJECTED: {
        const solicitudId = event.entity.id;
        const solicitanteId = asString(after, 'solicitanteUsuarioId');
        if (solicitudId === null || solicitanteId === null) return;
        const aprobada = event.type === AUDIT_ACTIONS.APPROVAL_APPROVED;
        const titulo = asString(after, 'titulo') ?? 'Solicitud de aprobación';
        const comentarios = asString(after, 'comentariosResolucion');
        await this.emitNotification({
          destinatarioUsuarioId: solicitanteId,
          destinatarioTipo: 'USUARIO',
          tipo: 'INFORMATIVA',
          categoriaEvento: aprobada ? 'APROBACION_APROBADA' : 'APROBACION_RECHAZADA',
          prioridad: 'MEDIA',
          titulo: aprobada ? `Solicitud aprobada: ${titulo}` : `Solicitud rechazada: ${titulo}`,
          mensaje:
            comentarios !== null
              ? `Resolución (${aprobada ? 'APROBADA' : 'RECHAZADA'}): ${comentarios}`
              : `Tu solicitud ha sido marcada como ${aprobada ? 'APROBADA' : 'RECHAZADA'}.`,
          claveDeduplicacion: `APPROVAL_RES:${solicitudId}:${aprobada ? 'OK' : 'KO'}`,
          entidadTipo: 'SOLICITUD_APROBACION',
          entidadId: solicitudId,
          clienteId: asString(after, 'clienteId'),
          enlaceRuta: '/trabajo-diario?tab=aprobaciones',
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.COMMENT_MENTION_CREATED: {
        const destinatarioId = asString(after, 'destinatarioUsuarioId');
        if (destinatarioId === null) return;
        const comentarioId = asString(after, 'comentarioId') ?? event.entity.id;
        const autorNombre = asString(after, 'autorNombre') ?? event.actor?.email ?? 'Un compañero';
        const extracto = asString(after, 'extracto') ?? 'Te han mencionado en un comentario interno.';
        const enlaceRuta = asString(after, 'enlaceRuta');
        await this.emitNotification({
          destinatarioUsuarioId: destinatarioId,
          destinatarioTipo: 'USUARIO',
          tipo: 'INFORMATIVA',
          categoriaEvento: 'COMENTARIO_MENCION',
          prioridad: 'MEDIA',
          titulo: `${autorNombre} te mencionó en un comentario interno`,
          mensaje: extracto,
          claveDeduplicacion: comentarioId !== null ? `MENTION:${comentarioId}:${destinatarioId}` : null,
          entidadTipo: 'COMENTARIO',
          entidadId: comentarioId,
          clienteId: asString(after, 'clienteId'),
          enlaceRuta,
          occurredAt: event.occurredAt,
        });
        return;
      }

      case AUDIT_ACTIONS.SUBSCRIPTION_REACTIVATION_DUE: {
        const suscripcionId = asString(after, 'suscripcionId') ?? event.entity.id;
        if (suscripcionId === null) return;
        const clienteId = asString(after, 'clienteId');
        const responsableId =
          asString(after, 'responsableUsuarioId') ??
          (clienteId !== null ? await this.store.findClientResponsibleUserId(clienteId) : null);
        const fecha = asString(after, 'fechaReactivacionPrevista') ?? '';
        await this.emitNotification({
          destinatarioUsuarioId: responsableId,
          destinatarioTipo: responsableId !== null ? 'RESPONSABLE_CARTERA' : 'BANDEJA_ADMINISTRACION',
          tipo: 'ALERTA',
          categoriaEvento: 'REACTIVACION_SUSCRIPCION',
          prioridad: 'MEDIA',
          titulo: 'Suscripción suspendida pendiente de revisión de reactivación',
          mensaje: `La suscripción alcanzó su fecha prevista de reactivación (${fecha}) y requiere confirmación explícita (FR-54).`,
          claveDeduplicacion: `SUB_REACT:${suscripcionId}:${fecha}`,
          entidadTipo: 'SUSCRIPCION',
          entidadId: suscripcionId,
          clienteId,
          enlaceRuta: `/suscripciones/${suscripcionId}`,
          occurredAt: event.occurredAt,
        });
        return;
      }
    }
  }
}
