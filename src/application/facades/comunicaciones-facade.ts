import { buildReminderDeliveryIdempotencyKey } from '../../domain/automation/batch-idempotency';
import {
  CalendarioLaboral,
  checkBusinessDayWithCalendars,
  validateNonWorkingWeekdays,
  type BusinessDayCheckResult as DomainBusinessDayCheck,
} from '../../domain/automation/calendario-laboral';
import { E164_PHONE_REGEX, evaluateWhatsAppEligibility } from '../../domain/automation/delivery-status';
import type { IAttemptLogger, ICalendarLookup, NotificationAttachmentRef } from '../../domain/automation/notifier';
import type { NotifierFactoryRegistry } from '../../domain/automation/notifier-factory';
import {
  ALLOWED_TEMPLATE_VARIABLES,
  assertValidTemplateContent,
  buildSampleTemplateContext,
  formatTemplateAmount,
  renderTemplate,
  resolveTemplateForLanguage,
  type TemplateRenderContext,
} from '../../domain/automation/plantilla-notificacion';
import type { ClaveAvisoRecordatorio } from '../../domain/automation/reminder-schedule';
import type { EstadoFactura } from '../../domain/billing/factura-state';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { isUniqueViolation } from '../../infrastructure/db/repositories/scope-sql';
import {
  diffDaysBusinessDate,
  nowUtcIso,
  parseBusinessDate,
  toBusinessDate,
  type BusinessDate,
} from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { cents } from '../../shared/money';
import type {
  BusinessDayCheckResult,
  CalendarDetail,
  CalendarSummary,
  CreateCalendarRequest,
  CreateHolidayRequest,
  HolidayPublic,
  ListCalendarsQuery,
  UpdateCalendarRequest,
} from '../../shared/schemas/calendar';
import type {
  CommunicationControlPublic,
  DeliveriesListResponse,
  DeliveryAttemptPublic,
  DeliveryDetail,
  DeliveryPublic,
  EligibleRecipientPublic,
  InvoiceDeliveriesResponse,
  ListDeliveriesQuery,
  PauseRemindersRequest,
  ResumeRemindersRequest,
  RetryDeliveryRequest,
  RetryDeliveryResponse,
  SendInvoiceDeliveryRequest,
  SendInvoiceDeliveryResponse,
} from '../../shared/schemas/communications';
import type {
  CreateTemplateRequest,
  ListTemplatesQuery,
  PreviewTemplateRequest,
  RestoreTemplateVersionRequest,
  TemplateDetail,
  TemplatePreviewResponse,
  TemplatePublic,
  TemplatesListResponse,
  TemplateVersionPublic,
  TestSendTemplateRequest,
  UpdateTemplateRequest,
} from '../../shared/schemas/templates';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import { parseFiscalSnapshot } from '../billing/mappers';
import {
  IDEMPOTENCY_PENDING_BODY,
  type IBillingConfigRepository,
  type IIdempotencyRepository,
  type IInvoiceRepository,
  type InvoiceView,
} from '../billing/ports';
import type { AccessScopeFilter, IClientRepository } from '../clients/ports';
import type {
  CalendarListItem,
  CalendarWithHolidays,
  CommunicationControlRecord,
  DeliveryAttemptRecord,
  DeliveryView,
  EligibleBillingContactRecord,
  HolidayRecord,
  ICalendarRepository,
  IDeliveryRepository,
  ITemplateRepository,
  TemplateRecord,
  TemplateVersionRecord,
  TemplateWithVersions,
} from '../communications/ports';
import type { IDocumentRepository } from '../documents/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IdempotentResult } from './facturacion-facade';

const SENDABLE_INVOICE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>([
  'EMITIDA',
  'VENCIDA',
  'PAGADA',
  'RECTIFICADA',
  'INCOBRABLE',
]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ComunicacionesFacadeDeps {
  calendars: ICalendarRepository;
  templates: ITemplateRepository;
  deliveries: IDeliveryRepository & IAttemptLogger;
  invoices: IInvoiceRepository;
  clients: IClientRepository;
  billingConfig: IBillingConfigRepository;
  documents: IDocumentRepository;
  idempotency: IIdempotencyRepository;
  notifierRegistry: NotifierFactoryRegistry;
  eventBus: IDomainEventBus;
  /**
   * Proveedor del PDF legal inmutable (SLICE-07 §3.3): devuelve el `FACTURA_PDF` sellado en R2,
   * materializándolo una sola vez para facturas emitidas previas que aún no lo tengan.
   */
  legalPdf?: ILegalInvoicePdfProvider;
  clock?: Clock;
  idGenerator?: () => string;
}

export interface ILegalInvoicePdfProvider {
  ensureInvoiceLegalPdf(
    actor: AuthenticatedActor | null,
    facturaId: string,
    ctx: RequestContext,
  ): Promise<{ id: string; nombreOriginal: string }>;
}

export interface SendInvoiceDeliveryOptions {
  tareaBatchId?: string | null;
  customKeyBuilder?: (personaContactoId: string) => string;
}

export interface SendInvoiceReminderParams {
  actor: AuthenticatedActor | null;
  facturaId: string;
  claveAviso: ClaveAvisoRecordatorio;
  tag: string;
  fechaProgramada: BusinessDate;
  tareaBatchId: string;
  ctx: RequestContext;
}

export interface SendInvoiceReminderResult {
  status: 'ENVIADO' | 'APLAZADO' | 'YA_ENVIADO' | 'SIN_CONTACTOS' | 'FALLIDO';
  enviosCreados: number;
  enviosAplazados: number;
  enviosFallidos: number;
  enviosYaExistentes: number;
  detalle: string;
}

export interface DispatchDeferredDeliveryParams {
  actor: AuthenticatedActor | null;
  deliveryId: string;
  fechaNegocio: BusinessDate;
  ctx: RequestContext;
}

export interface DispatchDeferredDeliveryResult {
  outcome: 'DESPACHADO' | 'DIA_NO_HABIL' | 'FACTURA_CERRADA_O_PAUSADA' | 'YA_PROCESADO' | 'FALLIDO';
  detalle: string;
}

export interface IComunicacionesFacade {
  listCalendars(query: ListCalendarsQuery): Promise<CalendarSummary[]>;
  getCalendar(id: string): Promise<CalendarDetail>;
  createCalendar(actor: AuthenticatedActor, input: CreateCalendarRequest, ctx: RequestContext): Promise<CalendarDetail>;
  updateCalendar(actor: AuthenticatedActor, id: string, input: UpdateCalendarRequest, ctx: RequestContext): Promise<CalendarDetail>;
  addHoliday(actor: AuthenticatedActor, calendarioId: string, input: CreateHolidayRequest, ctx: RequestContext): Promise<HolidayPublic>;
  deleteHoliday(actor: AuthenticatedActor, calendarioId: string, holidayId: string, ctx: RequestContext): Promise<{ id: string; calendarioId: string; eliminado: true }>;
  checkBusinessDay(fecha: BusinessDate, pais: string): Promise<BusinessDayCheckResult>;
  listTemplates(query: ListTemplatesQuery): Promise<TemplatesListResponse>;
  getTemplate(id: string): Promise<TemplateDetail>;
  createTemplate(actor: AuthenticatedActor, input: CreateTemplateRequest, ctx: RequestContext): Promise<TemplateDetail>;
  updateTemplate(actor: AuthenticatedActor, id: string, input: UpdateTemplateRequest, ctx: RequestContext): Promise<TemplateDetail>;
  restoreTemplateVersion(actor: AuthenticatedActor, id: string, input: RestoreTemplateVersionRequest, ctx: RequestContext): Promise<TemplateDetail>;
  previewTemplate(actor: AuthenticatedActor, id: string, input: PreviewTemplateRequest): Promise<TemplatePreviewResponse['preview']>;
  testSendTemplate(actor: AuthenticatedActor, id: string, input: TestSendTemplateRequest, ctx: RequestContext): Promise<DeliveryDetail>;
  listDeliveries(query: ListDeliveriesQuery, scope: AccessScopeFilter): Promise<DeliveriesListResponse>;
  getDelivery(id: string): Promise<DeliveryDetail>;
  getInvoiceDeliveries(facturaId: string): Promise<InvoiceDeliveriesResponse>;
  sendInvoice(
    actor: AuthenticatedActor | null,
    facturaId: string,
    input: SendInvoiceDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
    options?: SendInvoiceDeliveryOptions,
  ): Promise<IdempotentResult<SendInvoiceDeliveryResponse>>;
  sendInvoiceReminder(params: SendInvoiceReminderParams): Promise<SendInvoiceReminderResult>;
  dispatchDeferredDelivery(params: DispatchDeferredDeliveryParams): Promise<DispatchDeferredDeliveryResult>;
  dispatchDeferredDeliveries(params: {
    actor: AuthenticatedActor | null;
    deliveryIds: readonly string[];
    fechaNegocio: BusinessDate;
    ctx: RequestContext;
  }): Promise<Map<string, DispatchDeferredDeliveryResult>>;
  retryDelivery(
    actor: AuthenticatedActor,
    deliveryId: string,
    input: RetryDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<RetryDeliveryResponse>>;
  pauseInvoiceReminders(actor: AuthenticatedActor, facturaId: string, input: PauseRemindersRequest, ctx: RequestContext): Promise<CommunicationControlPublic>;
  resumeInvoiceReminders(actor: AuthenticatedActor, facturaId: string, input: ResumeRemindersRequest, ctx: RequestContext): Promise<CommunicationControlPublic>;
}

function toEventContext(ctx: RequestContext | null) {
  return { requestId: ctx?.requestId ?? null, ipOrigen: ctx?.ipOrigen ?? null };
}

function versionConflict(currentVersion: number): ConflictError {
  return new ConflictError('El recurso ha sido modificado por otro usuario. Recargue los datos antes de guardar.', {
    details: { conflictType: 'VERSION_CONFLICT', currentVersion },
  });
}

function toHolidayPublic(h: HolidayRecord): HolidayPublic {
  return {
    id: h.id,
    calendarioId: h.calendarioId,
    fecha: h.fecha,
    nombre: h.nombre,
    creadoPorUsuarioId: h.creadoPorUsuarioId,
    createdAt: h.createdAt,
  };
}

function toCalendarSummary(c: CalendarListItem): CalendarSummary {
  return {
    id: c.id,
    anio: c.anio,
    pais: c.pais,
    nombre: c.nombre,
    diasNoLaborables: c.diasNoLaborables,
    activo: c.activo,
    totalFestivos: c.festivosCount,
    creadoPorUsuarioId: c.creadoPorUsuarioId,
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function toCalendarDetail(c: CalendarWithHolidays): CalendarDetail {
  return {
    id: c.id,
    anio: c.anio,
    pais: c.pais,
    nombre: c.nombre,
    diasNoLaborables: c.diasNoLaborables,
    activo: c.activo,
    totalFestivos: c.festivos.length,
    creadoPorUsuarioId: c.creadoPorUsuarioId,
    festivos: c.festivos.map(toHolidayPublic),
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function toTemplatePublic(t: TemplateRecord): TemplatePublic {
  return {
    id: t.id,
    codigo: t.codigo,
    nombre: t.nombre,
    tipo: t.tipo,
    canal: t.canal,
    idioma: t.idioma,
    asunto: t.asunto,
    contenido: t.contenido,
    versionActual: t.versionActual,
    activa: t.activa,
    creadoPorUsuarioId: t.creadoPorUsuarioId,
    actualizadoPorUsuarioId: t.actualizadoPorUsuarioId,
    version: t.version,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function toTemplateVersionPublic(v: TemplateVersionRecord): TemplateVersionPublic {
  return {
    id: v.id,
    plantillaId: v.plantillaId,
    numeroVersion: v.numeroVersion,
    asunto: v.asunto,
    contenido: v.contenido,
    motivoCambio: v.motivoCambio,
    creadoPorUsuarioId: v.creadoPorUsuarioId,
    createdAt: v.createdAt,
  };
}

function toTemplateDetail(t: TemplateWithVersions): TemplateDetail {
  return {
    ...toTemplatePublic(t),
    versiones: t.versiones.map(toTemplateVersionPublic),
    variablesPermitidas: [...ALLOWED_TEMPLATE_VARIABLES],
  };
}

function toAttemptPublic(a: DeliveryAttemptRecord): DeliveryAttemptPublic {
  return {
    id: a.id,
    registroEnvioId: a.registroEnvioId,
    numeroIntento: a.numeroIntento,
    fechaIntento: a.fechaIntento,
    tipoIntento: a.tipoIntento,
    canal: a.canal,
    destinoUsado: a.destinoUsado,
    resultado: a.resultado,
    codigoError: a.codigoError,
    detalleResultado: a.detalleResultado,
    referenciaExterna: a.referenciaExterna,
    ejecutadoPorUsuarioId: a.ejecutadoPorUsuarioId,
    createdAt: a.createdAt,
  };
}

function toDeliveryPublic(d: DeliveryView): DeliveryPublic {
  return {
    id: d.id,
    facturaId: d.facturaId,
    facturaNumero: d.facturaNumero,
    clienteId: d.clienteId,
    clienteNombre: d.clienteNombre,
    personaContactoId: d.personaContactoId,
    plantillaId: d.plantillaId,
    plantillaVersion: d.plantillaVersion,
    claveAviso: d.claveAviso,
    canal: d.canal,
    nombreDestinatario: d.nombreDestinatario,
    destinatario: d.destinatario,
    idiomaAplicado: d.idiomaAplicado,
    asuntoRenderizado: d.asuntoRenderizado,
    contenidoRenderizado: d.contenidoRenderizado,
    estado: d.estado,
    fechaProgramada: d.fechaProgramada,
    aplazadoDesdeFecha: d.aplazadoDesdeFecha,
    fechaEnvio: d.fechaEnvio,
    numeroIntentos: d.numeroIntentos,
    resultadoEntrega: d.resultadoEntrega,
    whatsappContingenciaEstado: d.whatsappContingenciaEstado,
    esPrueba: d.esPrueba,
    iniciadoPorUsuarioId: d.iniciadoPorUsuarioId,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function toDeliveryDetail(d: DeliveryView, attempts: readonly DeliveryAttemptRecord[]): DeliveryDetail {
  return {
    ...toDeliveryPublic(d),
    intentos: attempts.map(toAttemptPublic),
    emailActualContacto: d.emailActualContacto,
  };
}

function toEligibleRecipientPublic(c: EligibleBillingContactRecord): EligibleRecipientPublic {
  const wa = evaluateWhatsAppEligibility({
    telefono: c.telefono,
    telefonoValido: c.telefonoValido,
    consentimientoWhatsapp: c.consentimientoWhatsapp,
  });
  return {
    personaContactoId: c.personaContactoId,
    nombre: c.nombre,
    email: c.email,
    idioma: c.idioma,
    telefono: c.telefono,
    telefonoValido: c.telefonoValido,
    consentimientoWhatsApp: c.consentimientoWhatsapp,
    whatsappElegible: wa.eligible,
    motivoWhatsappNoElegible: wa.eligible ? null : wa.detail,
  };
}

function toControlPublic(facturaId: string, control: CommunicationControlRecord | null): CommunicationControlPublic {
  if (control === null) {
    return {
      facturaId,
      recordatoriosPausados: false,
      motivoPausa: null,
      detallePausa: null,
      pausadoEn: null,
      pausadoPorUsuarioId: null,
      fechaRevision: null,
      reanudadoEn: null,
      reanudadoPorUsuarioId: null,
      updatedAt: null,
    };
  }
  return {
    facturaId: control.facturaId,
    recordatoriosPausados: control.recordatoriosPausados,
    motivoPausa: control.motivoPausa,
    detallePausa: control.detallePausa,
    pausadoEn: control.pausadoEn,
    pausadoPorUsuarioId: control.pausadoPorUsuarioId,
    fechaRevision: control.fechaRevision,
    reanudadoEn: control.reanudadoEn,
    reanudadoPorUsuarioId: control.reanudadoPorUsuarioId,
    updatedAt: control.updatedAt,
  };
}

/**
 * Patrón **Facade** (`ComunicacionesFacade`) del Módulo 7 (SLICE-07):
 * Coordina Calendario Laboral, Plantillas versionadas, motor de envíos (Factory Method + Adapter + Decorator),
 * protocolo de rebote + contingencia WhatsApp, reintentos sin duplicación contable y pausas de recordatorios.
 */
export class ComunicacionesFacade implements IComunicacionesFacade, ICalendarLookup {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: ComunicacionesFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private async publish(
    actor: AuthenticatedActor | null,
    type: AuditAction,
    entidad: string,
    id: string | null,
    ctx: RequestContext | null,
    data: { before?: unknown; after?: unknown; motivo?: string | null },
  ): Promise<void> {
    await this.deps.eventBus.publish({
      type,
      occurredAt: nowUtcIso(this.clock),
      actor: actor === null ? null : actorToEventActor(actor),
      entity: { tipo: entidad, id },
      ...(data.before === undefined ? {} : { before: data.before }),
      ...(data.after === undefined ? {} : { after: data.after }),
      motivo: data.motivo ?? null,
      context: toEventContext(ctx),
    });
  }

  /* ------------------------------------ Idempotencia HTTP (NFR-05, NFR-24) ------------------------------------ */

  private async checkIdempotency<T>(
    key: string | null,
    operacion: IdempotencyOperation,
    actorId: string,
    resourceId: string,
    payload: unknown,
  ): Promise<{ requestHash: string; replayed: IdempotentResult<T> | null }> {
    if (key === null) return { requestHash: '', replayed: null };
    const requestHash = await computeRequestHash(resourceId, payload);
    const now = nowUtcIso(this.clock);
    const existing = await this.deps.idempotency.find(key, operacion, actorId);
    if (existing !== null) {
      if (existing.expiresAt <= now) {
        await this.deps.idempotency.deleteExpired(key, operacion, actorId, now);
      } else {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE, {
            details: { conflictType: 'IDEMPOTENCY_KEY_REUSED' },
          });
        }
        if (existing.responseBody !== IDEMPOTENCY_PENDING_BODY) {
          return {
            requestHash,
            replayed: {
              statusCode: existing.statusCode,
              body: JSON.parse(existing.responseBody) as T,
              replayed: true,
            },
          };
        }
      }
    }
    return { requestHash, replayed: null };
  }

  private async storeIdempotencyResult(
    key: string | null,
    operacion: IdempotencyOperation,
    actorId: string,
    requestHash: string,
    statusCode: number,
    entidadId: string,
    body: unknown,
  ): Promise<void> {
    if (key === null || this.deps.idempotency.save === undefined) return;
    const now = this.clock();
    await this.deps.idempotency.save({
      clave: key,
      operacion,
      usuarioId: actorId,
      requestHash,
      statusCode,
      responseBody: JSON.stringify(body),
      entidadId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
    });
  }

  /* ------------------------------------ Calendario Laboral (FR-28, RB-03) ------------------------------------ */

  async listCalendars(query: ListCalendarsQuery): Promise<CalendarSummary[]> {
    const items = await this.deps.calendars.list({ anio: query.anio, pais: query.pais });
    return items.map(toCalendarSummary);
  }

  async getCalendar(id: string): Promise<CalendarDetail> {
    const found = await this.deps.calendars.findById(id);
    if (found === null) throw new NotFoundError('El calendario laboral solicitado no existe.');
    return toCalendarDetail(found);
  }

  async createCalendar(actor: AuthenticatedActor, input: CreateCalendarRequest, ctx: RequestContext): Promise<CalendarDetail> {
    const entity = new CalendarioLaboral({
      anio: input.anio,
      pais: input.pais,
      nombre: input.nombre,
      diasNoLaborables: input.diasNoLaborables,
    });
    const diasNoLaborables = [...entity.diasNoLaborables].sort((a, b) => a - b);
    const now = nowUtcIso(this.clock);
    const id = this.newId();

    try {
      const created = await this.deps.calendars.insert({
        id,
        anio: entity.anio,
        pais: entity.pais,
        nombre: entity.nombre,
        diasNoLaborables,
        activo: input.activo,
        creadoPorUsuarioId: actor.id,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      await this.publish(actor, AUDIT_ACTIONS.CALENDAR_CREATED, AUDIT_ENTITIES.CALENDARIO_LABORAL, id, ctx, {
        after: { anio: created.anio, pais: created.pais, nombre: created.nombre, diasNoLaborables },
      });
      return toCalendarDetail(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Ya existe un calendario laboral para el país ${entity.pais} y el año ${entity.anio}.`, {
          details: { conflictType: 'DUPLICATE_CALENDAR', anio: entity.anio, pais: entity.pais },
        });
      }
      throw error;
    }
  }

  async updateCalendar(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateCalendarRequest,
    ctx: RequestContext,
  ): Promise<CalendarDetail> {
    const current = await this.deps.calendars.findById(id);
    if (current === null) throw new NotFoundError('El calendario laboral solicitado no existe.');
    if (current.version !== input.version) throw versionConflict(current.version);

    const validatedDays =
      input.diasNoLaborables === undefined ? undefined : validateNonWorkingWeekdays(input.diasNoLaborables);

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.calendars.update(
      id,
      input.version,
      {
        ...(input.nombre === undefined ? {} : { nombre: input.nombre }),
        ...(validatedDays === undefined ? {} : { diasNoLaborables: validatedDays }),
        ...(input.activo === undefined ? {} : { activo: input.activo }),
      },
      now,
    );
    if (updated === null) {
      const latest = await this.deps.calendars.findById(id);
      if (latest === null) throw new NotFoundError('El calendario laboral solicitado no existe.');
      throw versionConflict(latest.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.CALENDAR_UPDATED, AUDIT_ENTITIES.CALENDARIO_LABORAL, id, ctx, {
      before: { nombre: current.nombre, diasNoLaborables: current.diasNoLaborables, activo: current.activo },
      after: { nombre: updated.nombre, diasNoLaborables: updated.diasNoLaborables, activo: updated.activo },
    });
    return toCalendarDetail(updated);
  }

  async addHoliday(
    actor: AuthenticatedActor,
    calendarioId: string,
    input: CreateHolidayRequest,
    ctx: RequestContext,
  ): Promise<HolidayPublic> {
    const calendar = await this.deps.calendars.findById(calendarioId);
    if (calendar === null) throw new NotFoundError('El calendario laboral solicitado no existe.');

    const fecha = parseBusinessDate(input.fecha);
    const domainCalendar = new CalendarioLaboral({
      anio: calendar.anio,
      pais: calendar.pais,
      nombre: calendar.nombre,
      diasNoLaborables: calendar.diasNoLaborables,
      festivos: calendar.festivos,
    });
    domainCalendar.validarFestivo(fecha);

    const now = nowUtcIso(this.clock);
    const id = this.newId();
    try {
      const holiday = await this.deps.calendars.addHoliday({
        id,
        calendarioId,
        fecha,
        nombre: input.nombre,
        creadoPorUsuarioId: actor.id,
        createdAt: now,
      });
      await this.publish(actor, AUDIT_ACTIONS.CALENDAR_HOLIDAY_CREATED, AUDIT_ENTITIES.FESTIVO_CALENDARIO, id, ctx, {
        after: { calendarioId, fecha, nombre: holiday.nombre },
      });
      return toHolidayPublic(holiday);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(`La fecha ${fecha} ya está registrada como festivo en este calendario.`, {
          details: { conflictType: 'DUPLICATE_HOLIDAY', calendarioId, fecha },
        });
      }
      throw error;
    }
  }

  async deleteHoliday(
    actor: AuthenticatedActor,
    calendarioId: string,
    holidayId: string,
    ctx: RequestContext,
  ): Promise<{ id: string; calendarioId: string; eliminado: true }> {
    const holiday = await this.deps.calendars.findHolidayById(calendarioId, holidayId);
    if (holiday === null) throw new NotFoundError('El festivo solicitado no existe en este calendario.');

    const deleted = await this.deps.calendars.deleteHoliday(calendarioId, holidayId);
    if (!deleted) throw new NotFoundError('El festivo solicitado no existe en este calendario.');

    await this.publish(actor, AUDIT_ACTIONS.CALENDAR_HOLIDAY_DELETED, AUDIT_ENTITIES.FESTIVO_CALENDARIO, holidayId, ctx, {
      before: { calendarioId, fecha: holiday.fecha, nombre: holiday.nombre },
    });
    return { id: holidayId, calendarioId, eliminado: true };
  }

  async checkBusinessDay(fecha: BusinessDate, pais: string): Promise<DomainBusinessDayCheck> {
    const validatedDate = parseBusinessDate(fecha);
    const normalizedCountry = pais.trim().toUpperCase();
    const year = Number(validatedDate.slice(0, 4));
    const records = await this.deps.calendars.findActiveByCountryAndYears(normalizedCountry, [year, year + 1]);

    const byYear = new Map<number, CalendarioLaboral>();
    for (const rec of records) {
      byYear.set(
        rec.anio,
        new CalendarioLaboral({
          anio: rec.anio,
          pais: rec.pais,
          nombre: rec.nombre,
          diasNoLaborables: rec.diasNoLaborables,
          festivos: rec.festivos,
        }),
      );
    }
    return checkBusinessDayWithCalendars(validatedDate, normalizedCountry, byYear);
  }

  /* ------------------------------------ Plantillas de Notificación (FR-79, FR-80) ------------------------------------ */

  async listTemplates(query: ListTemplatesQuery): Promise<TemplatesListResponse> {
    const items = await this.deps.templates.list({
      codigo: query.codigo,
      tipo: query.tipo,
      canal: query.canal,
      idioma: query.idioma,
      activa: query.activa,
    });
    return {
      items: items.map(toTemplatePublic),
      variablesPermitidas: [...ALLOWED_TEMPLATE_VARIABLES],
    };
  }

  async getTemplate(id: string): Promise<TemplateDetail> {
    const found = await this.deps.templates.findById(id);
    if (found === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');
    return toTemplateDetail(found);
  }

  async createTemplate(
    actor: AuthenticatedActor,
    input: CreateTemplateRequest,
    ctx: RequestContext,
  ): Promise<TemplateDetail> {
    if (input.canal === 'EMAIL' && (!input.asunto || input.asunto.trim().length < 3)) {
      throw new UnprocessableEntityError('El asunto es obligatorio para plantillas de canal EMAIL (mínimo 3 caracteres).', {
        details: { rule: 'TEMPLATE_SUBJECT_REQUIRED' },
      });
    }
    if (input.canal === 'WHATSAPP' && input.asunto !== undefined && input.asunto !== null && input.asunto.trim().length > 0) {
      throw new UnprocessableEntityError('Las plantillas de canal WHATSAPP no deben tener asunto.', {
        details: { rule: 'TEMPLATE_WHATSAPP_NO_SUBJECT' },
      });
    }
    const asunto = input.canal === 'EMAIL' ? (input.asunto ?? null) : null;
    assertValidTemplateContent(asunto, input.contenido);

    const now = nowUtcIso(this.clock);
    const id = this.newId();
    try {
      const created = await this.deps.templates.insertWithInitialVersion(
        {
          id,
          codigo: input.codigo,
          nombre: input.nombre,
          tipo: input.tipo,
          canal: input.canal,
          idioma: input.idioma,
          asunto,
          contenido: input.contenido,
          versionActual: 1,
          activa: input.activa,
          creadoPorUsuarioId: actor.id,
          actualizadoPorUsuarioId: actor.id,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: this.newId(),
          plantillaId: id,
          numeroVersion: 1,
          asunto,
          contenido: input.contenido,
          motivoCambio: input.motivoCambio,
          creadoPorUsuarioId: actor.id,
          createdAt: now,
        },
      );

      await this.publish(actor, AUDIT_ACTIONS.TEMPLATE_CREATED, AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx, {
        after: { codigo: created.codigo, canal: created.canal, idioma: created.idioma, versionActual: 1 },
      });
      return toTemplateDetail(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          `Ya existe una plantilla para ${input.codigo} (${input.canal}) en idioma «${input.idioma}».`,
          { details: { conflictType: 'DUPLICATE_TEMPLATE', codigo: input.codigo, canal: input.canal, idioma: input.idioma } },
        );
      }
      throw error;
    }
  }

  async updateTemplate(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateTemplateRequest,
    ctx: RequestContext,
  ): Promise<TemplateDetail> {
    const current = await this.deps.templates.findById(id);
    if (current === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');
    if (current.version !== input.version) throw versionConflict(current.version);

    const nextAsunto =
      input.asunto === undefined
        ? current.asunto
        : current.canal === 'WHATSAPP'
          ? null
          : input.asunto;
    const nextContenido = input.contenido === undefined ? current.contenido : input.contenido;

    if (current.canal === 'EMAIL' && (nextAsunto === null || nextAsunto.trim().length < 3)) {
      throw new UnprocessableEntityError('El asunto es obligatorio para plantillas de canal EMAIL (mínimo 3 caracteres).', {
        details: { rule: 'TEMPLATE_SUBJECT_REQUIRED' },
      });
    }
    if (current.canal === 'WHATSAPP' && input.asunto !== undefined && input.asunto !== null && input.asunto.trim().length > 0) {
      throw new UnprocessableEntityError('Las plantillas de canal WHATSAPP no deben tener asunto.', {
        details: { rule: 'TEMPLATE_WHATSAPP_NO_SUBJECT' },
      });
    }

    assertValidTemplateContent(nextAsunto, nextContenido);

    const contentChanged = nextAsunto !== current.asunto || nextContenido !== current.contenido;
    if (contentChanged && (!input.motivoCambio || input.motivoCambio.trim().length < 3)) {
      throw new UnprocessableEntityError('Debe indicar el motivo del cambio (mínimo 3 caracteres) al modificar el asunto o contenido de una plantilla.', {
        details: { rule: 'TEMPLATE_CHANGE_REASON_REQUIRED' },
      });
    }

    const now = nowUtcIso(this.clock);
    const nextVersionActual = contentChanged ? current.versionActual + 1 : current.versionActual;

    const updated = await this.deps.templates.updateWithOptionalVersion({
      id,
      expectedVersion: input.version,
      changes: {
        ...(input.nombre === undefined ? {} : { nombre: input.nombre }),
        ...(input.asunto === undefined ? {} : { asunto: nextAsunto }),
        ...(input.contenido === undefined ? {} : { contenido: nextContenido }),
        ...(input.activa === undefined ? {} : { activa: input.activa }),
        ...(contentChanged ? { versionActual: nextVersionActual } : {}),
        actualizadoPorUsuarioId: actor.id,
      },
      newVersionRow: contentChanged
        ? {
            id: this.newId(),
            plantillaId: id,
            numeroVersion: nextVersionActual,
            asunto: nextAsunto,
            contenido: nextContenido,
            motivoCambio: input.motivoCambio!.trim(),
            creadoPorUsuarioId: actor.id,
            createdAt: now,
          }
        : null,
      now,
    });

    if (updated === null) {
      const latest = await this.deps.templates.findById(id);
      if (latest === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');
      throw versionConflict(latest.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.TEMPLATE_UPDATED, AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx, {
      before: { nombre: current.nombre, versionActual: current.versionActual, activa: current.activa },
      after: { nombre: updated.nombre, versionActual: updated.versionActual, activa: updated.activa },
      motivo: input.motivoCambio ?? null,
    });
    return toTemplateDetail(updated);
  }

  async restoreTemplateVersion(
    actor: AuthenticatedActor,
    id: string,
    input: RestoreTemplateVersionRequest,
    ctx: RequestContext,
  ): Promise<TemplateDetail> {
    const current = await this.deps.templates.findById(id);
    if (current === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');
    if (current.version !== input.version) throw versionConflict(current.version);

    const targetVersion = current.versiones.find((v) => v.numeroVersion === input.numeroVersion);
    if (targetVersion === undefined) {
      throw new NotFoundError(`La versión v${input.numeroVersion} no existe en el historial de esta plantilla.`);
    }

    assertValidTemplateContent(targetVersion.asunto, targetVersion.contenido);

    const now = nowUtcIso(this.clock);
    const nextVersionActual = current.versionActual + 1;
    const motivo = `Restauración de v${input.numeroVersion}: ${input.motivoCambio}`;

    const updated = await this.deps.templates.updateWithOptionalVersion({
      id,
      expectedVersion: input.version,
      changes: {
        asunto: targetVersion.asunto,
        contenido: targetVersion.contenido,
        versionActual: nextVersionActual,
        actualizadoPorUsuarioId: actor.id,
      },
      newVersionRow: {
        id: this.newId(),
        plantillaId: id,
        numeroVersion: nextVersionActual,
        asunto: targetVersion.asunto,
        contenido: targetVersion.contenido,
        motivoCambio: motivo,
        creadoPorUsuarioId: actor.id,
        createdAt: now,
      },
      now,
    });

    if (updated === null) {
      const latest = await this.deps.templates.findById(id);
      if (latest === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');
      throw versionConflict(latest.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.TEMPLATE_VERSION_RESTORED, AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx, {
      before: { versionActual: current.versionActual },
      after: { versionActual: updated.versionActual, restauradaDesde: input.numeroVersion },
      motivo,
    });
    return toTemplateDetail(updated);
  }

  private async buildContextFromInvoice(
    invoice: InvoiceView,
    contact: { nombre: string; email: string } | null,
    referenceDate: BusinessDate,
  ): Promise<TemplateRenderContext> {
    const snapshot = parseFiscalSnapshot(invoice.datosFiscalesEmision);
    const [config, clientAgg] = await Promise.all([
      snapshot === null ? this.deps.billingConfig.getConfig() : Promise.resolve(null),
      snapshot === null ? this.deps.clients.findById(invoice.clienteId) : Promise.resolve(null),
    ]);

    const emisorNombre = snapshot?.emisor.nombreEmpresa ?? config?.nombreEmpresa ?? 'TurbineH';
    const emisorEmail = snapshot?.emisor.emailContacto ?? config?.emailContacto ?? 'facturacion@turbineh.com';
    const emisorTelefono = snapshot?.emisor.telefonoContacto ?? config?.telefonoContacto ?? '';
    const clienteNombre = snapshot?.receptor.nombreComercial ?? clientAgg?.cliente.nombre ?? invoice.clienteNombre;
    const clienteRazonSocial = snapshot?.receptor.razonSocial ?? clientAgg?.fiscal?.razonSocial ?? invoice.clienteNombre;

    const daysDiff = diffDaysBusinessDate(referenceDate, invoice.fechaVencimiento);
    const diasParaVencimiento = daysDiff > 0 ? String(daysDiff) : '0';
    const diasRetraso = daysDiff < 0 ? String(Math.abs(daysDiff)) : '0';

    // RB-32: jamás se incluyen notas ni comentarios internos en el contexto de comunicación al cliente.
    return {
      emisorNombre,
      emisorEmail,
      emisorTelefono,
      clienteNombre,
      clienteRazonSocial,
      contactoNombre: contact?.nombre ?? 'Departamento de Facturación',
      contactoEmail: contact?.email ?? 'facturacion@cliente.example',
      facturaNumero: invoice.numeroFactura ?? 'BORRADOR',
      facturaFechaEmision: invoice.fechaEmision ?? referenceDate,
      facturaFechaVencimiento: invoice.fechaVencimiento,
      facturaImporteTotal: formatTemplateAmount(cents(invoice.importeTotalCents), invoice.divisa),
      facturaSaldoPendiente: formatTemplateAmount(cents(invoice.saldoPendienteCents), invoice.divisa),
      facturaDivisa: invoice.divisa,
      facturaPeriodo: invoice.periodoFacturado ?? (invoice.fechaEmision ?? referenceDate).slice(0, 7),
      diasParaVencimiento,
      diasRetraso,
    };
  }

  async previewTemplate(
    _actor: AuthenticatedActor,
    id: string,
    input: PreviewTemplateRequest,
  ): Promise<TemplatePreviewResponse['preview']> {
    const template = await this.deps.templates.findById(id);
    if (template === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');

    const asunto = input.asuntoDraft !== undefined ? input.asuntoDraft : template.asunto;
    const contenido = input.contenidoDraft !== undefined ? input.contenidoDraft : template.contenido;

    let context: TemplateRenderContext;
    let contextoUsado: 'FACTURA_REAL' | 'MUESTRA_SINTETICA' = 'MUESTRA_SINTETICA';
    let facturaNumero: string | null = null;

    if (input.facturaId !== undefined) {
      const invoice = await this.deps.invoices.findView(input.facturaId);
      if (invoice === null) throw new NotFoundError('La factura seleccionada para previsualizar no existe.');
      const contacts = await this.deps.deliveries.findEligibleBillingContacts(invoice.clienteId);
      context = await this.buildContextFromInvoice(invoice, contacts[0] ?? null, this.today());
      contextoUsado = 'FACTURA_REAL';
      facturaNumero = invoice.numeroFactura;
    } else {
      context = buildSampleTemplateContext();
    }

    const rendered = renderTemplate(asunto, contenido, context);

    return {
      plantillaId: template.id,
      codigo: template.codigo,
      canal: template.canal,
      idioma: template.idioma,
      asuntoRenderizado: rendered.asuntoRenderizado,
      contenidoRenderizado: rendered.contenidoRenderizado,
      variablesDetectadas: rendered.variablesUsadas,
      contextoUsado,
      facturaNumero,
    };
  }

  async testSendTemplate(
    actor: AuthenticatedActor,
    id: string,
    input: TestSendTemplateRequest,
    ctx: RequestContext,
  ): Promise<DeliveryDetail> {
    const template = await this.deps.templates.findById(id);
    if (template === null) throw new NotFoundError('La plantilla de notificación solicitada no existe.');

    const destino = input.destino.trim();
    if (template.canal === 'EMAIL' && !EMAIL_PATTERN.test(destino)) {
      throw new UnprocessableEntityError('Para probar una plantilla EMAIL debe indicar una dirección de correo válida.', {
        details: { rule: 'TEST_SEND_INVALID_EMAIL', destino },
      });
    }
    if (template.canal === 'WHATSAPP' && !E164_PHONE_REGEX.test(destino)) {
      throw new UnprocessableEntityError('Para probar una plantilla WHATSAPP debe indicar un teléfono E.164 válido (p. ej. +34600112233).', {
        details: { rule: 'TEST_SEND_INVALID_PHONE', destino },
      });
    }

    let context: TemplateRenderContext;
    if (input.facturaId !== undefined) {
      const invoice = await this.deps.invoices.findView(input.facturaId);
      if (invoice === null) throw new NotFoundError('La factura seleccionada para el envío de prueba no existe.');
      context = await this.buildContextFromInvoice(
        invoice,
        { nombre: input.nombreDestinatario, email: template.canal === 'EMAIL' ? destino : 'prueba@cliente.example' },
        this.today(),
      );
    } else {
      context = buildSampleTemplateContext({
        contactoNombre: input.nombreDestinatario,
        ...(template.canal === 'EMAIL' ? { contactoEmail: destino } : {}),
      });
    }

    const rendered = renderTemplate(template.asunto, template.contenido, context);
    const scheduledDate = input.fechaEnvioSimulada ? parseBusinessDate(input.fechaEnvioSimulada) : this.today();
    const now = nowUtcIso(this.clock);
    const deliveryId = this.newId();
    const normalizedDest = template.canal === 'EMAIL' ? destino.toLowerCase() : destino;

    await this.deps.deliveries.insertDelivery({
      id: deliveryId,
      facturaId: null,
      clienteId: null,
      personaContactoId: null,
      plantillaId: template.id,
      plantillaVersion: template.versionActual,
      tareaBatchId: null,
      claveAviso: 'PRUEBA_PLANTILLA',
      claveIdempotencia: null,
      canal: template.canal,
      nombreDestinatario: input.nombreDestinatario,
      destinatario: normalizedDest,
      idiomaAplicado: template.idioma,
      asuntoRenderizado: rendered.asuntoRenderizado,
      contenidoRenderizado: rendered.contenidoRenderizado,
      estado: 'PENDIENTE',
      fechaProgramada: scheduledDate,
      aplazadoDesdeFecha: null,
      fechaEnvio: null,
      numeroIntentos: 0,
      resultadoEntrega: null,
      whatsappContingenciaEstado: 'NO_APLICA',
      esPrueba: true,
      iniciadoPorUsuarioId: actor.id,
      createdAt: now,
      updatedAt: now,
    });

    const notifier = this.deps.notifierRegistry.get(template.canal).createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    const result = await notifier.send({
      deliveryRecordId: deliveryId,
      canal: template.canal,
      recipientAddress: normalizedDest,
      recipientName: input.nombreDestinatario,
      subject: rendered.asuntoRenderizado,
      body: rendered.contenidoRenderizado,
      scheduledDate,
      countryCode: 'ES',
      respectBusinessDays: !input.bypassCalendarioLaboral,
      initialAttemptType: 'PRUEBA',
      startingAttemptNumber: 1,
      whatsappConsentConfirmed: true,
      executedByUserId: actor?.id ?? null,
    });

    const afterNow = nowUtcIso(this.clock);
    await this.deps.deliveries.updateDeliveryProgress(
      deliveryId,
      {
        estado: result.status === 'APLAZADO' ? 'PENDIENTE' : result.status,
        ...(result.deferredToDate ? { fechaProgramada: result.deferredToDate, aplazadoDesdeFecha: result.deferredFromDate } : {}),
        fechaEnvio: result.status === 'APLAZADO' ? null : afterNow,
        numeroIntentos: result.attempts,
        resultadoEntrega: result.detail,
      },
      afterNow,
    );

    await this.publish(actor, AUDIT_ACTIONS.TEMPLATE_TEST_SENT, AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, template.id, ctx, {
      after: {
        deliveryId,
        canal: template.canal,
        destino: normalizedDest,
        resultado: result.outcome,
        esPrueba: true,
      },
    });

    return this.getDelivery(deliveryId);
  }

  /* ------------------------------------ Envíos, Reintentos y Observabilidad ------------------------------------ */

  async listDeliveries(query: ListDeliveriesQuery, scope: AccessScopeFilter): Promise<DeliveriesListResponse> {
    const { items, total, metrics } = await this.deps.deliveries.list(
      {
        limit: query.limit,
        offset: query.offset,
        estado: query.estado,
        canal: query.canal,
        claveAviso: query.claveAviso,
        facturaId: query.facturaId,
        clienteId: query.clienteId,
        esPrueba: query.esPrueba,
        desde: query.desde === undefined ? undefined : parseBusinessDate(query.desde),
        hasta: query.hasta === undefined ? undefined : parseBusinessDate(query.hasta),
        search: query.search !== undefined && query.search.length > 0 ? query.search : undefined,
      },
      scope,
    );

    return {
      items: items.map(toDeliveryPublic),
      total,
      limit: query.limit,
      offset: query.offset,
      metrics,
    };
  }

  async getDelivery(id: string): Promise<DeliveryDetail> {
    const view = await this.deps.deliveries.findViewById(id);
    if (view === null) throw new NotFoundError('El registro de envío solicitado no existe.');
    const attemptsMap = await this.deps.deliveries.findAttemptsByDeliveryIds([id]);
    return toDeliveryDetail(view, attemptsMap.get(id) ?? []);
  }

  async getInvoiceDeliveries(facturaId: string): Promise<InvoiceDeliveriesResponse> {
    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    const [control, eligibleContacts, deliveries] = await Promise.all([
      this.deps.deliveries.getCommunicationControl(facturaId),
      this.deps.deliveries.findEligibleBillingContacts(invoice.clienteId),
      this.deps.deliveries.findByInvoiceId(facturaId),
    ]);
    const attemptsMap = await this.deps.deliveries.findAttemptsByDeliveryIds(deliveries.map((d) => d.id));

    const usableContacts = eligibleContacts.filter((c) => EMAIL_PATTERN.test(c.email.trim()));

    return {
      facturaId,
      estadoEntrega: invoice.estadoEntrega,
      controlComunicacion: toControlPublic(facturaId, control),
      destinatariosElegibles: usableContacts.map(toEligibleRecipientPublic),
      envios: deliveries.map((d) => toDeliveryDetail(d, attemptsMap.get(d.id) ?? [])),
    };
  }

  private async runWhatsAppBounceContingency(params: {
    actor: AuthenticatedActor | null;
    ctx: RequestContext;
    deliveryId: string;
    invoice: InvoiceView;
    contact: EligibleBillingContactRecord;
    nextAttemptNumber: number;
    scheduledDate: BusinessDate;
    countryCode: string;
  }): Promise<void> {
    const { actor, ctx, deliveryId, invoice, contact, nextAttemptNumber, scheduledDate, countryCode } = params;
    const eligibility = evaluateWhatsAppEligibility({
      telefono: contact.telefono,
      telefonoValido: contact.telefonoValido,
      consentimientoWhatsapp: contact.consentimientoWhatsapp,
    });

    const now = nowUtcIso(this.clock);
    if (!eligibility.eligible) {
      await this.deps.deliveries.logAttempt({
        registroEnvioId: deliveryId,
        numeroIntento: nextAttemptNumber,
        fechaIntento: now,
        tipoIntento: 'CONTINGENCIA_WHATSAPP',
        canal: 'WHATSAPP',
        destinoUsado: contact.telefono ?? 'sin-telefono',
        resultado: eligibility.reason,
        codigoError: eligibility.reason === 'OMITIDO_SIN_CONSENTIMIENTO' ? 'WA_NO_CONSENT' : 'WA_INVALID_PHONE',
        detalleResultado: eligibility.detail,
        referenciaExterna: null,
        ejecutadoPorUsuarioId: actor?.id ?? null,
      });

      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          numeroIntentos: nextAttemptNumber,
          whatsappContingenciaEstado: eligibility.reason,
        },
        now,
      );

      await this.publish(
        actor,
        AUDIT_ACTIONS.DELIVERY_WHATSAPP_CONTINGENCY_OMITTED,
        AUDIT_ENTITIES.REGISTRO_ENVIO,
        deliveryId,
        ctx,
        {
          after: {
            facturaId: invoice.id,
            personaContactoId: contact.personaContactoId,
            motivo: eligibility.reason,
            esPrueba: false,
          },
        },
      );
      return;
    }

    const candidates = await this.deps.templates.findActiveCandidates('CONTINGENCIA_REBOTE_WHATSAPP', 'WHATSAPP');
    const resolved = resolveTemplateForLanguage(candidates, 'CONTINGENCIA_REBOTE_WHATSAPP', 'WHATSAPP', contact.idioma);
    const context = await this.buildContextFromInvoice(invoice, contact, scheduledDate);
    const rendered = renderTemplate(null, resolved.template.contenido, context);

    const waNotifier = this.deps.notifierRegistry.get('WHATSAPP').createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    // RB-20: aviso de contingencia WhatsApp permitido de forma inmediata durante pausa.
    const waResult = await waNotifier.send({
      deliveryRecordId: deliveryId,
      canal: 'WHATSAPP',
      recipientAddress: eligibility.phone,
      recipientName: contact.nombre,
      subject: null,
      body: rendered.contenidoRenderizado,
      scheduledDate,
      countryCode,
      respectBusinessDays: false,
      initialAttemptType: 'CONTINGENCIA_WHATSAPP',
      startingAttemptNumber: nextAttemptNumber,
      whatsappConsentConfirmed: true,
      executedByUserId: actor?.id ?? null,
    });

    const afterNow = nowUtcIso(this.clock);
    const waState = waResult.outcome === 'ENVIADO' ? 'ENVIADO' : 'FALLIDO';

    // Invariante Q-10 / FR-59: registros_envio.estado PERMANECE 'FALLIDO' aunque WhatsApp tenga éxito.
    await this.deps.deliveries.updateDeliveryProgress(
      deliveryId,
      {
        numeroIntentos: nextAttemptNumber + waResult.attempts - 1,
        whatsappContingenciaEstado: waState,
      },
      afterNow,
    );

    await this.publish(
      actor,
      waState === 'ENVIADO'
        ? AUDIT_ACTIONS.DELIVERY_WHATSAPP_CONTINGENCY_SENT
        : AUDIT_ACTIONS.DELIVERY_WHATSAPP_CONTINGENCY_FAILED,
      AUDIT_ENTITIES.REGISTRO_ENVIO,
      deliveryId,
      ctx,
      {
        after: {
          facturaId: invoice.id,
          personaContactoId: contact.personaContactoId,
          destino: eligibility.phone,
          resultado: waResult.outcome,
          referenciaExterna: waResult.externalRef,
          esPrueba: false,
        },
      },
    );
  }

  async sendInvoice(
    actor: AuthenticatedActor | null,
    facturaId: string,
    input: SendInvoiceDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
    options?: SendInvoiceDeliveryOptions,
  ): Promise<IdempotentResult<SendInvoiceDeliveryResponse>> {
    const operacion = IDEMPOTENCY_OPERATIONS.INVOICE_SEND;
    const effectiveIdempotencyKey = actor !== null ? idempotencyKey : null;
    const { requestHash, replayed } = await this.checkIdempotency<SendInvoiceDeliveryResponse>(
      effectiveIdempotencyKey,
      operacion,
      actor?.id ?? '',
      facturaId,
      input,
    );
    if (replayed !== null) return replayed;

    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    if (!SENDABLE_INVOICE_STATES.has(invoice.estado)) {
      throw new UnprocessableEntityError(
        `Solo pueden enviarse facturas emitidas (estado actual: ${invoice.estado}).`,
        { details: { rule: 'INVOICE_NOT_EMITTED', estado: invoice.estado } },
      );
    }

    const attachmentRef = await this.resolveLegalPdfAttachment(actor, invoice, ctx);

    const allEligible = (await this.deps.deliveries.findEligibleBillingContacts(invoice.clienteId)).filter((c) =>
      EMAIL_PATTERN.test(c.email.trim()),
    );
    let targets: EligibleBillingContactRecord[] = allEligible;

    if (input.contactoIds !== undefined) {
      const requested = new Set(input.contactoIds);
      targets = allEligible.filter((c) => requested.has(c.personaContactoId));
      if (targets.length !== requested.size) {
        throw new UnprocessableEntityError(
          'Uno o más contactos seleccionados no son contactos de facturación activos de este cliente.',
          { details: { rule: 'INVALID_BILLING_CONTACTS' } },
        );
      }
    }

    if (targets.length === 0) {
      const control = await this.deps.deliveries.getCommunicationControl(facturaId);
      const body: SendInvoiceDeliveryResponse = {
        facturaId,
        estadoEntrega: invoice.estadoEntrega,
        envios: [],
        advertencias: [
          {
            codigo: 'SIN_CONTACTOS_FACTURACION',
            mensaje:
              'El cliente no dispone de contactos de facturación activos. La factura permanece emitida con entrega PENDIENTE (FR-32).',
          },
        ],
        controlComunicacion: toControlPublic(facturaId, control),
      };
      if (actor !== null) {
        await this.storeIdempotencyResult(effectiveIdempotencyKey, operacion, actor.id, requestHash, 201, facturaId, body);
      }
      return { statusCode: 201, body, replayed: false };
    }

    const emailTemplates = await this.deps.templates.findActiveCandidates('FACTURA_EMITIDA', 'EMAIL');
    const scheduledDate = input.fechaEnvioSimulada ? parseBusinessDate(input.fechaEnvioSimulada) : this.today();
    const countryCode = parseFiscalSnapshot(invoice.datosFiscalesEmision)?.emisor.pais ?? 'ES';

    const emailNotifier = this.deps.notifierRegistry.get('EMAIL').createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    const createdIds: string[] = [];

    for (const contact of targets) {
      const resolved = resolveTemplateForLanguage(emailTemplates, 'FACTURA_EMITIDA', 'EMAIL', contact.idioma);
      const context = await this.buildContextFromInvoice(invoice, contact, scheduledDate);
      const rendered = renderTemplate(resolved.template.asunto, resolved.template.contenido, context);

      const deliveryId = this.newId();
      const now = nowUtcIso(this.clock);
      const normalizedEmail = contact.email.trim().toLowerCase();
      const deliveryKey =
        options?.customKeyBuilder !== undefined
          ? options.customKeyBuilder(contact.personaContactoId)
          : effectiveIdempotencyKey && actor !== null
            ? `${actor.id}:${facturaId}:${effectiveIdempotencyKey}:${contact.personaContactoId}`
            : null;

      if (options?.customKeyBuilder !== undefined) {
        try {
          await this.deps.deliveries.insertDelivery({
            id: deliveryId,
            facturaId: invoice.id,
            clienteId: invoice.clienteId,
            personaContactoId: contact.personaContactoId,
            plantillaId: resolved.template.id,
            plantillaVersion: resolved.template.versionActual,
            tareaBatchId: options.tareaBatchId ?? null,
            claveAviso: 'FACTURA_EMITIDA',
            claveIdempotencia: deliveryKey,
            canal: 'EMAIL',
            nombreDestinatario: contact.nombre,
            destinatario: normalizedEmail,
            idiomaAplicado: resolved.idiomaAplicado,
            asuntoRenderizado: rendered.asuntoRenderizado,
            contenidoRenderizado: rendered.contenidoRenderizado,
            estado: 'PENDIENTE',
            fechaProgramada: scheduledDate,
            aplazadoDesdeFecha: null,
            fechaEnvio: null,
            numeroIntentos: 0,
            resultadoEntrega: null,
            whatsappContingenciaEstado: 'NO_APLICA',
            esPrueba: false,
            iniciadoPorUsuarioId: actor?.id ?? null,
            createdAt: now,
            updatedAt: now,
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            continue;
          }
          throw error;
        }
      } else {
        await this.insertInvoiceDeliveryOrConflict({
          id: deliveryId,
          facturaId: invoice.id,
          clienteId: invoice.clienteId,
          personaContactoId: contact.personaContactoId,
          plantillaId: resolved.template.id,
          plantillaVersion: resolved.template.versionActual,
          tareaBatchId: options?.tareaBatchId ?? null,
          claveAviso: 'FACTURA_EMITIDA',
          claveIdempotencia: deliveryKey,
          canal: 'EMAIL',
          nombreDestinatario: contact.nombre,
          destinatario: normalizedEmail,
          idiomaAplicado: resolved.idiomaAplicado,
          asuntoRenderizado: rendered.asuntoRenderizado,
          contenidoRenderizado: rendered.contenidoRenderizado,
          estado: 'PENDIENTE',
          fechaProgramada: scheduledDate,
          aplazadoDesdeFecha: null,
          fechaEnvio: null,
          numeroIntentos: 0,
          resultadoEntrega: null,
          whatsappContingenciaEstado: 'NO_APLICA',
          esPrueba: false,
          iniciadoPorUsuarioId: actor?.id ?? null,
          createdAt: now,
          updatedAt: now,
        });
      }

      createdIds.push(deliveryId);

      const result = await emailNotifier.send({
        deliveryRecordId: deliveryId,
        canal: 'EMAIL',
        recipientAddress: normalizedEmail,
        recipientName: contact.nombre,
        subject: rendered.asuntoRenderizado,
        body: rendered.contenidoRenderizado,
        scheduledDate,
        countryCode,
        respectBusinessDays: !input.bypassCalendarioLaboral,
        initialAttemptType: 'ENVIO_INICIAL',
        startingAttemptNumber: 1,
        attachmentRef,
        executedByUserId: actor?.id ?? null,
      });

      const afterNow = nowUtcIso(this.clock);
      if (result.status === 'APLAZADO') {
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'PENDIENTE',
            fechaProgramada: result.deferredToDate ?? scheduledDate,
            aplazadoDesdeFecha: result.deferredFromDate ?? scheduledDate,
            fechaEnvio: null,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_DEFERRED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: invoice.id,
            destinatario: normalizedEmail,
            aplazadoDesdeFecha: result.deferredFromDate,
            fechaProgramada: result.deferredToDate,
            esPrueba: false,
          },
        });
      } else if (result.status === 'ENTREGADO') {
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'ENTREGADO',
            fechaEnvio: afterNow,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_SUCCEEDED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: invoice.id,
            destinatario: normalizedEmail,
            intentos: result.attempts,
            referenciaExterna: result.externalRef,
            esPrueba: false,
          },
        });
      } else {
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'FALLIDO',
            fechaEnvio: afterNow,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );

        if (result.outcome === 'REBOTADO_PERMANENTE') {
          await this.publish(actor, AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
            after: {
              facturaId: invoice.id,
              clienteId: invoice.clienteId,
              destinatario: normalizedEmail,
              codigoError: result.errorCode,
              detalle: result.detail,
              esPrueba: false,
            },
          });

          await this.runWhatsAppBounceContingency({
            actor,
            ctx,
            deliveryId,
            invoice,
            contact,
            nextAttemptNumber: result.attempts + 1,
            scheduledDate,
            countryCode,
          });
        } else {
          await this.publish(actor, AUDIT_ACTIONS.DELIVERY_FAILED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
            after: {
              facturaId: invoice.id,
              destinatario: normalizedEmail,
              codigoError: result.errorCode,
              detalle: result.detail,
              esPrueba: false,
            },
          });
        }
      }
    }

    const [refreshedInvoice, control, attemptsMap] = await Promise.all([
      this.deps.invoices.findView(facturaId),
      this.deps.deliveries.getCommunicationControl(facturaId),
      this.deps.deliveries.findAttemptsByDeliveryIds(createdIds),
    ]);
    const deliveryDetails: DeliveryDetail[] = [];
    for (const id of createdIds) {
      const view = await this.deps.deliveries.findViewById(id);
      if (view !== null) {
        deliveryDetails.push(toDeliveryDetail(view, attemptsMap.get(id) ?? []));
      }
    }

    const body: SendInvoiceDeliveryResponse = {
      facturaId,
      estadoEntrega: refreshedInvoice?.estadoEntrega ?? invoice.estadoEntrega,
      envios: deliveryDetails,
      advertencias: [],
      controlComunicacion: toControlPublic(facturaId, control),
    };

    if (actor !== null) {
      await this.storeIdempotencyResult(effectiveIdempotencyKey, operacion, actor.id, requestHash, 201, facturaId, body);
    }
    return { statusCode: 201, body, replayed: false };
  }

  /**
   * Envía un recordatorio de pago (`FR-10`, `FR-60`, `RB-03`, `NFR-05`) reutilizando el pipeline completo
   * de `SLICE-07` (`NotifierFactory` + `BusinessDayDeferredNotifierDecorator` + `RetryNotifierDecorator`
   * + `AttemptLoggingNotifierDecorator` + protocolo de rebote + contingencia WhatsApp).
   */
  async sendInvoiceReminder(params: SendInvoiceReminderParams): Promise<SendInvoiceReminderResult> {
    const { actor, facturaId, claveAviso, tag, fechaProgramada, tareaBatchId, ctx } = params;
    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    const targets = (await this.deps.deliveries.findEligibleBillingContacts(invoice.clienteId)).filter((c) =>
      EMAIL_PATTERN.test(c.email.trim()),
    );
    if (targets.length === 0) {
      return {
        status: 'SIN_CONTACTOS',
        enviosCreados: 0,
        enviosAplazados: 0,
        enviosFallidos: 0,
        enviosYaExistentes: 0,
        detalle: `El cliente de la factura ${invoice.numeroFactura ?? facturaId} no dispone de contactos de facturación con correo válido (FR-32).`,
      };
    }

    const emailTemplates = await this.deps.templates.findActiveCandidates(claveAviso, 'EMAIL');
    const countryCode = parseFiscalSnapshot(invoice.datosFiscalesEmision)?.emisor.pais ?? 'ES';
    const emailNotifier = this.deps.notifierRegistry.get('EMAIL').createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    let enviosCreados = 0;
    let enviosAplazados = 0;
    let enviosFallidos = 0;
    let enviosYaExistentes = 0;
    let deferredTargetDate: BusinessDate | null = null;

    for (const contact of targets) {
      const claveIdempotencia = buildReminderDeliveryIdempotencyKey(facturaId, contact.personaContactoId, tag);
      const resolved = resolveTemplateForLanguage(emailTemplates, claveAviso, 'EMAIL', contact.idioma);
      const context = await this.buildContextFromInvoice(invoice, contact, fechaProgramada);
      const rendered = renderTemplate(resolved.template.asunto, resolved.template.contenido, context);

      const deliveryId = this.newId();
      const now = nowUtcIso(this.clock);
      const normalizedEmail = contact.email.trim().toLowerCase();

      try {
        await this.deps.deliveries.insertDelivery({
          id: deliveryId,
          facturaId: invoice.id,
          clienteId: invoice.clienteId,
          personaContactoId: contact.personaContactoId,
          plantillaId: resolved.template.id,
          plantillaVersion: resolved.template.versionActual,
          tareaBatchId,
          claveAviso,
          claveIdempotencia,
          canal: 'EMAIL',
          nombreDestinatario: contact.nombre,
          destinatario: normalizedEmail,
          idiomaAplicado: resolved.idiomaAplicado,
          asuntoRenderizado: rendered.asuntoRenderizado,
          contenidoRenderizado: rendered.contenidoRenderizado,
          estado: 'PENDIENTE',
          fechaProgramada,
          aplazadoDesdeFecha: null,
          fechaEnvio: null,
          numeroIntentos: 0,
          resultadoEntrega: null,
          whatsappContingenciaEstado: 'NO_APLICA',
          esPrueba: false,
          iniciadoPorUsuarioId: actor?.id ?? null,
          createdAt: now,
          updatedAt: now,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          enviosYaExistentes += 1;
          continue;
        }
        throw error;
      }

      enviosCreados += 1;

      const result = await emailNotifier.send({
        deliveryRecordId: deliveryId,
        canal: 'EMAIL',
        recipientAddress: normalizedEmail,
        recipientName: contact.nombre,
        subject: rendered.asuntoRenderizado,
        body: rendered.contenidoRenderizado,
        scheduledDate: fechaProgramada,
        countryCode,
        respectBusinessDays: true,
        initialAttemptType: 'ENVIO_INICIAL',
        startingAttemptNumber: 1,
        executedByUserId: actor?.id ?? null,
      });

      const afterNow = nowUtcIso(this.clock);
      if (result.status === 'APLAZADO') {
        enviosAplazados += 1;
        deferredTargetDate = result.deferredToDate ?? fechaProgramada;
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'PENDIENTE',
            fechaProgramada: result.deferredToDate ?? fechaProgramada,
            aplazadoDesdeFecha: result.deferredFromDate ?? fechaProgramada,
            fechaEnvio: null,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_DEFERRED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: invoice.id,
            claveAviso,
            tag,
            destinatario: normalizedEmail,
            aplazadoDesdeFecha: result.deferredFromDate,
            fechaProgramada: result.deferredToDate,
            esPrueba: false,
          },
        });
      } else if (result.status === 'ENTREGADO') {
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'ENTREGADO',
            fechaEnvio: afterNow,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_SUCCEEDED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: invoice.id,
            claveAviso,
            tag,
            destinatario: normalizedEmail,
            intentos: result.attempts,
            referenciaExterna: result.externalRef,
            esPrueba: false,
          },
        });
      } else {
        enviosFallidos += 1;
        await this.deps.deliveries.updateDeliveryProgress(
          deliveryId,
          {
            estado: 'FALLIDO',
            fechaEnvio: afterNow,
            numeroIntentos: result.attempts,
            resultadoEntrega: result.detail,
            whatsappContingenciaEstado: 'NO_APLICA',
          },
          afterNow,
        );

        if (result.outcome === 'REBOTADO_PERMANENTE') {
          await this.publish(actor, AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
            after: {
              facturaId: invoice.id,
              clienteId: invoice.clienteId,
              claveAviso,
              tag,
              destinatario: normalizedEmail,
              codigoError: result.errorCode,
              detalle: result.detail,
              esPrueba: false,
            },
          });
          await this.runWhatsAppBounceContingency({
            actor,
            ctx,
            deliveryId,
            invoice,
            contact,
            nextAttemptNumber: result.attempts + 1,
            scheduledDate: fechaProgramada,
            countryCode,
          });
        } else {
          await this.publish(actor, AUDIT_ACTIONS.DELIVERY_FAILED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
            after: {
              facturaId: invoice.id,
              claveAviso,
              tag,
              destinatario: normalizedEmail,
              codigoError: result.errorCode,
              detalle: result.detail,
              esPrueba: false,
            },
          });
        }
      }
    }

    if (enviosCreados === 0 && enviosYaExistentes > 0) {
      return {
        status: 'YA_ENVIADO',
        enviosCreados,
        enviosAplazados,
        enviosFallidos,
        enviosYaExistentes,
        detalle: `El recordatorio ${tag} ya estaba registrado previamente para todos los contactos (${enviosYaExistentes}) de ${invoice.numeroFactura ?? facturaId}.`,
      };
    }
    if (enviosAplazados > 0 && enviosAplazados === enviosCreados) {
      return {
        status: 'APLAZADO',
        enviosCreados,
        enviosAplazados,
        enviosFallidos,
        enviosYaExistentes,
        detalle: `Recordatorio ${tag} aplazado por día no laborable al ${deferredTargetDate ?? fechaProgramada} (${enviosAplazados} envío(s), RB-03).`,
      };
    }
    if (enviosFallidos > 0 && enviosFallidos === enviosCreados) {
      return {
        status: 'FALLIDO',
        enviosCreados,
        enviosAplazados,
        enviosFallidos,
        enviosYaExistentes,
        detalle: `Fallaron los ${enviosFallidos} envío(s) del recordatorio ${tag} para ${invoice.numeroFactura ?? facturaId}.`,
      };
    }
    return {
      status: 'ENVIADO',
      enviosCreados,
      enviosAplazados,
      enviosFallidos,
      enviosYaExistentes,
      detalle: `Recordatorio ${tag} (${claveAviso}) enviado a ${enviosCreados - enviosFallidos} de ${enviosCreados} contacto(s) de ${invoice.numeroFactura ?? facturaId}.`,
    };
  }

  /**
   * Despacha un envío previamente aplazado por festivo (`RB-03`) reutilizando el mismo `RegistroEnvio`
   * sin duplicar registros ni documentos contables.
   */
  async dispatchDeferredDelivery(params: DispatchDeferredDeliveryParams): Promise<DispatchDeferredDeliveryResult> {
    const { actor, deliveryId, fechaNegocio, ctx } = params;
    const current = await this.deps.deliveries.findViewById(deliveryId);
    if (current === null || current.estado !== 'PENDIENTE') {
      return {
        outcome: 'YA_PROCESADO',
        detalle: `El envío ${deliveryId} ya no está pendiente de despacho.`,
      };
    }

    const invoice = current.facturaId ? await this.deps.invoices.findView(current.facturaId) : null;
    if (invoice !== null) {
      const closedStates: ReadonlySet<EstadoFactura> = new Set(['PAGADA', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE']);
      const control = await this.deps.deliveries.getCommunicationControl(invoice.id);
      const isReminder = current.claveAviso !== 'FACTURA_EMITIDA';
      if (
        closedStates.has(invoice.estado) ||
        (isReminder && (invoice.saldoPendienteCents <= 0 || control?.recordatoriosPausados === true))
      ) {
        return {
          outcome: 'FACTURA_CERRADA_O_PAUSADA',
          detalle: `Se omite el envío aplazado de ${invoice.numeroFactura ?? invoice.id}: la factura está cerrada, saldada o con recordatorios pausados.`,
        };
      }
    }

    const countryCode = invoice ? (parseFiscalSnapshot(invoice.datosFiscalesEmision)?.emisor.pais ?? 'ES') : 'ES';
    const dayCheck = await this.checkBusinessDay(fechaNegocio, countryCode);
    if (!dayCheck.esDiaHabil) {
      return {
        outcome: 'DIA_NO_HABIL',
        detalle: `La fecha ${fechaNegocio} sigue siendo no laborable (${dayCheck.motivoNoHabil ?? 'festivo/fin de semana'}); se mantiene aplazado hasta ${dayCheck.siguienteDiaHabil}.`,
      };
    }

    const attachmentRef =
      current.claveAviso === 'FACTURA_EMITIDA' && invoice !== null
        ? await this.resolveLegalPdfAttachment(actor, invoice, ctx)
        : undefined;
    const nextAttemptNumber = await this.deps.deliveries.getNextAttemptNumber(deliveryId);

    const notifier = this.deps.notifierRegistry.get(current.canal).createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    const result = await notifier.send({
      deliveryRecordId: deliveryId,
      canal: current.canal,
      recipientAddress: current.destinatario,
      recipientName: current.nombreDestinatario,
      subject: current.asuntoRenderizado,
      body: current.contenidoRenderizado,
      scheduledDate: fechaNegocio,
      countryCode,
      respectBusinessDays: true,
      initialAttemptType: 'REINTENTO',
      startingAttemptNumber: nextAttemptNumber,
      ...(attachmentRef === undefined ? {} : { attachmentRef }),
      whatsappConsentConfirmed: true,
      executedByUserId: actor?.id ?? null,
    });

    const totalAttempts = nextAttemptNumber + result.attempts - 1;
    const afterNow = nowUtcIso(this.clock);

    if (result.status === 'APLAZADO') {
      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          estado: 'PENDIENTE',
          fechaProgramada: result.deferredToDate ?? fechaNegocio,
          numeroIntentos: totalAttempts,
          resultadoEntrega: result.detail,
        },
        afterNow,
      );
      return { outcome: 'DIA_NO_HABIL', detalle: result.detail };
    }

    if (result.status === 'ENTREGADO' || result.status === 'ENVIADO') {
      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          estado: result.status,
          fechaProgramada: fechaNegocio,
          fechaEnvio: afterNow,
          numeroIntentos: totalAttempts,
          resultadoEntrega: result.detail,
        },
        afterNow,
      );
      await this.publish(actor, AUDIT_ACTIONS.DELIVERY_SUCCEEDED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
        after: {
          facturaId: current.facturaId,
          claveAviso: current.claveAviso,
          destinatario: current.destinatario,
          despachadoDesdeAplazamiento: true,
          aplazadoDesdeFecha: current.aplazadoDesdeFecha,
          intentosTotales: totalAttempts,
          referenciaExterna: result.externalRef,
          esPrueba: false,
        },
      });
      return {
        outcome: 'DESPACHADO',
        detalle: `Envío aplazado (${current.claveAviso}) hacia ${current.destinatario} despachado correctamente en día hábil (${fechaNegocio}).`,
      };
    }

    await this.deps.deliveries.updateDeliveryProgress(
      deliveryId,
      {
        estado: 'FALLIDO',
        fechaEnvio: afterNow,
        numeroIntentos: totalAttempts,
        resultadoEntrega: result.detail,
      },
      afterNow,
    );

    if (result.outcome === 'REBOTADO_PERMANENTE') {
      await this.publish(actor, AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
        after: {
          facturaId: current.facturaId,
          clienteId: current.clienteId,
          claveAviso: current.claveAviso,
          destinatario: current.destinatario,
          codigoError: result.errorCode,
          detalle: result.detail,
          esPrueba: false,
        },
      });
      if (invoice !== null && current.clienteId !== null && current.personaContactoId !== null) {
        const contact = await this.deps.deliveries.findContactLinkForClient(current.clienteId, current.personaContactoId);
        if (contact !== null) {
          await this.runWhatsAppBounceContingency({
            actor,
            ctx,
            deliveryId,
            invoice,
            contact,
            nextAttemptNumber: totalAttempts + 1,
            scheduledDate: fechaNegocio,
            countryCode,
          });
        }
      }
    } else {
      await this.publish(actor, AUDIT_ACTIONS.DELIVERY_FAILED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
        after: {
          facturaId: current.facturaId,
          claveAviso: current.claveAviso,
          destinatario: current.destinatario,
          codigoError: result.errorCode,
          detalle: result.detail,
          esPrueba: false,
        },
      });
    }

    return { outcome: 'FALLIDO', detalle: result.detail };
  }

  /** Despacha en bloque una lista de envíos aplazados reutilizando `dispatchDeferredDelivery`. */
  async dispatchDeferredDeliveries(params: {
    actor: AuthenticatedActor | null;
    deliveryIds: readonly string[];
    fechaNegocio: BusinessDate;
    ctx: RequestContext;
  }): Promise<Map<string, DispatchDeferredDeliveryResult>> {
    const results = new Map<string, DispatchDeferredDeliveryResult>();
    for (const deliveryId of params.deliveryIds) {
      results.set(
        deliveryId,
        await this.dispatchDeferredDelivery({
          actor: params.actor,
          deliveryId,
          fechaNegocio: params.fechaNegocio,
          ctx: params.ctx,
        }),
      );
    }
    return results;
  }

  /**
   * SLICE-07 §3.3: el aviso `FACTURA_EMITIDA` solo se despacha si existe el PDF legal inmutable en R2.
   * Se referencia por identificador de documento y nombre original (jamás por URL pública de R2, Invariante #6).
   */
  private async resolveLegalPdfAttachment(
    actor: AuthenticatedActor | null,
    invoice: InvoiceView,
    ctx: RequestContext,
  ): Promise<NotificationAttachmentRef> {
    let pdfDoc: { id: string; nombreOriginal: string } | null = await this.deps.documents.findLegalPdf(
      'FACTURA_PDF',
      invoice.id,
    );
    if (pdfDoc === null && this.deps.legalPdf !== undefined) {
      pdfDoc = await this.deps.legalPdf.ensureInvoiceLegalPdf(actor, invoice.id, ctx);
    }
    if (pdfDoc === null) {
      throw new UnprocessableEntityError(
        'La factura no dispone de su PDF legal sellado; no puede enviarse hasta que se genere (SLICE-07 §3.3).',
        { details: { rule: 'INVOICE_PDF_UNAVAILABLE', facturaId: invoice.id } },
      );
    }
    return { documentId: pdfDoc.id, filename: pdfDoc.nombreOriginal };
  }

  /**
   * Inserta el registro de envío; si choca con `uq_registros_envio_idempotencia` es porque otra petición
   * con la misma `Idempotency-Key` está despachando ya esta factura (doble clic concurrente, NFR-05/NFR-24).
   */
  private async insertInvoiceDeliveryOrConflict(record: Parameters<IDeliveryRepository['insertDelivery']>[0]): Promise<void> {
    try {
      await this.deps.deliveries.insertDelivery(record);
    } catch (error) {
      if (record.claveIdempotencia !== null && isUniqueViolation(error)) {
        throw new ConflictError(
          'Ya hay un envío en curso de esta factura con la misma clave de idempotencia. Espere a que termine y recargue.',
          { details: { conflictType: 'IDEMPOTENCY_IN_PROGRESS' } },
        );
      }
      throw error;
    }
  }

  async retryDelivery(
    actor: AuthenticatedActor,
    deliveryId: string,
    input: RetryDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<RetryDeliveryResponse>> {
    const operacion = IDEMPOTENCY_OPERATIONS.DELIVERY_RETRY;
    const { requestHash, replayed } = await this.checkIdempotency<RetryDeliveryResponse>(
      idempotencyKey,
      operacion,
      actor.id,
      deliveryId,
      input,
    );
    if (replayed !== null) return replayed;

    const current = await this.deps.deliveries.findViewById(deliveryId);
    if (current === null) throw new NotFoundError('El registro de envío solicitado no existe.');

    if (current.estado !== 'FALLIDO' && current.estado !== 'PENDIENTE') {
      throw new UnprocessableEntityError(
        `Solo se pueden reintentar o despachar envíos en estado FALLIDO o PENDIENTE (estado actual: ${current.estado}).`,
        { details: { rule: 'DELIVERY_NOT_RETRYABLE', estado: current.estado } },
      );
    }

    // RB-13: el snapshot original `registros_envio.destinatario` jamás se sobrescribe;
    // el destino efectivo del reintento se registra en `intentos_envio.destino_usado`.
    let destinoUsado = current.destinatario;
    if (input.destinoOverride !== undefined) {
      destinoUsado = input.destinoOverride.trim().toLowerCase();
    } else if (input.usarEmailActualizadoContacto) {
      if (!current.emailActualContacto) {
        throw new UnprocessableEntityError('El contacto asociado no dispone de un correo electrónico actualizado.', {
          details: { rule: 'CONTACT_EMAIL_UNAVAILABLE' },
        });
      }
      destinoUsado = current.emailActualContacto.trim().toLowerCase();
    }

    const nextAttemptNumber = await this.deps.deliveries.getNextAttemptNumber(deliveryId);
    const scheduledDate = input.fechaEnvioSimulada ? parseBusinessDate(input.fechaEnvioSimulada) : this.today();
    const invoice = current.facturaId ? await this.deps.invoices.findView(current.facturaId) : null;
    const countryCode = invoice ? (parseFiscalSnapshot(invoice.datosFiscalesEmision)?.emisor.pais ?? 'ES') : 'ES';

    const notifier = this.deps.notifierRegistry.get(current.canal).createDecoratedNotifier({
      calendarLookup: this,
      attemptLogger: this.deps.deliveries,
      nowIso: () => nowUtcIso(this.clock),
    });

    const result = await notifier.send({
      deliveryRecordId: deliveryId,
      canal: current.canal,
      recipientAddress: destinoUsado,
      recipientName: current.nombreDestinatario,
      subject: current.asuntoRenderizado,
      body: current.contenidoRenderizado,
      scheduledDate,
      countryCode,
      respectBusinessDays: !input.bypassCalendarioLaboral,
      initialAttemptType: 'REINTENTO',
      startingAttemptNumber: nextAttemptNumber,
      whatsappConsentConfirmed: true,
      executedByUserId: actor?.id ?? null,
    });

    const totalAttempts = nextAttemptNumber + result.attempts - 1;
    const afterNow = nowUtcIso(this.clock);

    if (result.status === 'APLAZADO') {
      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          estado: 'PENDIENTE',
          fechaProgramada: result.deferredToDate ?? scheduledDate,
          aplazadoDesdeFecha: result.deferredFromDate ?? scheduledDate,
          numeroIntentos: totalAttempts,
          resultadoEntrega: result.detail,
        },
        afterNow,
      );
      await this.publish(actor, AUDIT_ACTIONS.DELIVERY_DEFERRED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
        after: {
          facturaId: current.facturaId,
          destinatario: destinoUsado,
          aplazadoDesdeFecha: result.deferredFromDate,
          fechaProgramada: result.deferredToDate,
          esPrueba: current.esPrueba,
        },
        motivo: input.motivo ?? null,
      });
    } else if (result.status === 'ENTREGADO' || result.status === 'ENVIADO') {
      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          estado: result.status,
          fechaProgramada: scheduledDate,
          fechaEnvio: afterNow,
          numeroIntentos: totalAttempts,
          resultadoEntrega: result.detail,
        },
        afterNow,
      );
      await this.publish(actor, AUDIT_ACTIONS.DELIVERY_RETRY_SUCCEEDED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
        after: {
          facturaId: current.facturaId,
          destinatarioSnapshot: current.destinatario,
          destinoUsado,
          intentosTotales: totalAttempts,
          referenciaExterna: result.externalRef,
          esPrueba: current.esPrueba,
        },
        motivo: input.motivo ?? null,
      });
    } else {
      await this.deps.deliveries.updateDeliveryProgress(
        deliveryId,
        {
          estado: 'FALLIDO',
          fechaEnvio: afterNow,
          numeroIntentos: totalAttempts,
          resultadoEntrega: result.detail,
        },
        afterNow,
      );

      if (result.outcome === 'REBOTADO_PERMANENTE') {
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: current.facturaId,
            clienteId: current.clienteId,
            destinatario: destinoUsado,
            codigoError: result.errorCode,
            detalle: result.detail,
            esPrueba: current.esPrueba,
          },
          motivo: input.motivo ?? null,
        });

        if (
          !current.esPrueba &&
          invoice !== null &&
          current.clienteId !== null &&
          current.personaContactoId !== null &&
          current.whatsappContingenciaEstado !== 'ENVIADO'
        ) {
          const contact = await this.deps.deliveries.findContactLinkForClient(current.clienteId, current.personaContactoId);
          // No se repite una omisión idéntica ya registrada (mismo motivo, sin cambios en consentimiento/teléfono):
          // solo se reintenta la contingencia si nunca se evaluó, falló el envío o cambió la elegibilidad del contacto.
          const eligibility =
            contact === null
              ? null
              : evaluateWhatsAppEligibility({
                  telefono: contact.telefono,
                  telefonoValido: contact.telefonoValido,
                  consentimientoWhatsapp: contact.consentimientoWhatsapp,
                });
          const sameOmissionAlreadyLogged =
            eligibility !== null && !eligibility.eligible && eligibility.reason === current.whatsappContingenciaEstado;
          if (contact !== null && !sameOmissionAlreadyLogged) {
            await this.runWhatsAppBounceContingency({
              actor,
              ctx,
              deliveryId,
              invoice,
              contact,
              nextAttemptNumber: totalAttempts + 1,
              scheduledDate,
              countryCode,
            });
          }
        }
      } else {
        await this.publish(actor, AUDIT_ACTIONS.DELIVERY_FAILED, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx, {
          after: {
            facturaId: current.facturaId,
            destinatario: destinoUsado,
            codigoError: result.errorCode,
            detalle: result.detail,
            esPrueba: current.esPrueba,
          },
          motivo: input.motivo ?? null,
        });
      }
    }

    const [detail, refreshedInvoice] = await Promise.all([
      this.getDelivery(deliveryId),
      current.facturaId ? this.deps.invoices.findView(current.facturaId) : Promise.resolve(null),
    ]);
    const body: RetryDeliveryResponse = {
      delivery: detail,
      estadoEntregaFactura: refreshedInvoice?.estadoEntrega ?? null,
    };
    await this.storeIdempotencyResult(idempotencyKey, operacion, actor.id, requestHash, 200, deliveryId, body);
    return { statusCode: 200, body, replayed: false };
  }

  /* ------------------------------------ Control de Pausa de Recordatorios (RB-02, RB-20) ------------------------------------ */

  async pauseInvoiceReminders(
    actor: AuthenticatedActor,
    facturaId: string,
    input: PauseRemindersRequest,
    ctx: RequestContext,
  ): Promise<CommunicationControlPublic> {
    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');
    if (!SENDABLE_INVOICE_STATES.has(invoice.estado)) {
      throw new UnprocessableEntityError('Solo se pueden pausar recordatorios sobre facturas emitidas.', {
        details: { rule: 'INVOICE_NOT_EMITTED', estado: invoice.estado },
      });
    }

    const before = await this.deps.deliveries.getCommunicationControl(facturaId);
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.deliveries.upsertCommunicationControl({
      facturaId,
      recordatoriosPausados: true,
      motivoPausa: 'MANUAL',
      detallePausa: input.detalle,
      pausadoEn: now,
      pausadoPorUsuarioId: actor.id,
      fechaRevision: input.fechaRevision ? parseBusinessDate(input.fechaRevision) : null,
      reanudadoEn: null,
      reanudadoPorUsuarioId: null,
      updatedAt: now,
    });

    await this.publish(actor, AUDIT_ACTIONS.REMINDERS_PAUSED, AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA, facturaId, ctx, {
      before: before ? { recordatoriosPausados: before.recordatoriosPausados, motivoPausa: before.motivoPausa } : null,
      after: {
        facturaId,
        recordatoriosPausados: true,
        motivoPausa: 'MANUAL',
        fechaRevision: updated.fechaRevision,
      },
      motivo: input.detalle,
    });
    return toControlPublic(facturaId, updated);
  }

  async resumeInvoiceReminders(
    actor: AuthenticatedActor,
    facturaId: string,
    input: ResumeRemindersRequest,
    ctx: RequestContext,
  ): Promise<CommunicationControlPublic> {
    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    const before = await this.deps.deliveries.getCommunicationControl(facturaId);
    if (before === null || !before.recordatoriosPausados) {
      throw new UnprocessableEntityError('Los recordatorios de esta factura no se encuentran pausados.', {
        details: { rule: 'REMINDERS_NOT_PAUSED', facturaId },
      });
    }

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.deliveries.upsertCommunicationControl({
      ...before,
      recordatoriosPausados: false,
      reanudadoEn: now,
      reanudadoPorUsuarioId: actor.id,
      updatedAt: now,
    });

    await this.publish(actor, AUDIT_ACTIONS.REMINDERS_RESUMED, AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA, facturaId, ctx, {
      before: { recordatoriosPausados: true, motivoPausa: before.motivoPausa },
      after: { facturaId, recordatoriosPausados: false },
      motivo: input.motivo,
    });
    return toControlPublic(facturaId, updated);
  }
}
