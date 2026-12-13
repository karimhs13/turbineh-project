import type { BusinessDate } from '../../shared/datetime';
import type { EstadoEntrega } from '../../domain/billing/factura-state';
import type {
  CanalEnvio,
  ClaveAviso,
  CodigoPlantilla,
  EstadoEnvio,
  IdiomaPlantilla,
  MotivoPausaRecordatorio,
  ResultadoIntento,
  TipoIntento,
  TipoPlantilla,
  WhatsAppContingenciaEstado,
} from '../../infrastructure/db/schema/communications';
import type { AccessScopeFilter } from '../clients/ports';

/* ------------------------------------ Calendario Laboral ------------------------------------ */

export interface CalendarRecord {
  id: string;
  anio: number;
  pais: string;
  nombre: string;
  diasNoLaborables: number[];
  activo: boolean;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface HolidayRecord {
  id: string;
  calendarioId: string;
  fecha: BusinessDate;
  nombre: string;
  creadoPorUsuarioId: string;
  createdAt: string;
}

export interface CalendarWithHolidays extends CalendarRecord {
  festivos: HolidayRecord[];
}

export interface CalendarListItem extends CalendarRecord {
  festivosCount: number;
}

export interface ICalendarRepository {
  list(filter: { anio?: number | undefined; pais?: string | undefined }): Promise<CalendarListItem[]>;
  findById(id: string): Promise<CalendarWithHolidays | null>;
  findByYearAndCountry(anio: number, pais: string): Promise<CalendarWithHolidays | null>;
  findActiveByCountryAndYears(pais: string, years: readonly number[]): Promise<CalendarWithHolidays[]>;
  insert(record: CalendarRecord): Promise<CalendarWithHolidays>;
  update(
    id: string,
    expectedVersion: number,
    changes: { nombre?: string; diasNoLaborables?: number[]; activo?: boolean },
    now: string,
  ): Promise<CalendarWithHolidays | null>;
  addHoliday(holiday: HolidayRecord): Promise<HolidayRecord>;
  findHolidayById(calendarioId: string, holidayId: string): Promise<HolidayRecord | null>;
  deleteHoliday(calendarioId: string, holidayId: string): Promise<boolean>;
}

/* ------------------------------------ Plantillas de Notificación ------------------------------------ */

export interface TemplateRecord {
  id: string;
  codigo: CodigoPlantilla;
  nombre: string;
  tipo: TipoPlantilla;
  canal: CanalEnvio;
  idioma: IdiomaPlantilla;
  asunto: string | null;
  contenido: string;
  versionActual: number;
  activa: boolean;
  creadoPorUsuarioId: string;
  actualizadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateVersionRecord {
  id: string;
  plantillaId: string;
  numeroVersion: number;
  asunto: string | null;
  contenido: string;
  motivoCambio: string;
  creadoPorUsuarioId: string;
  creadoPorNombre: string | null;
  createdAt: string;
}

export interface TemplateWithVersions extends TemplateRecord {
  versiones: TemplateVersionRecord[];
}

export interface TemplateListFilter {
  codigo?: CodigoPlantilla | undefined;
  tipo?: TipoPlantilla | undefined;
  canal?: CanalEnvio | undefined;
  idioma?: IdiomaPlantilla | undefined;
  activa?: boolean | undefined;
}

export interface ITemplateRepository {
  list(filter: TemplateListFilter): Promise<TemplateRecord[]>;
  findById(id: string): Promise<TemplateWithVersions | null>;
  findActiveCandidates(codigo: CodigoPlantilla, canal: CanalEnvio): Promise<TemplateRecord[]>;
  insertWithInitialVersion(template: TemplateRecord, initialVersion: Omit<TemplateVersionRecord, 'creadoPorNombre'>): Promise<TemplateWithVersions>;
  updateWithOptionalVersion(params: {
    id: string;
    expectedVersion: number;
    changes: {
      nombre?: string;
      asunto?: string | null;
      contenido?: string;
      activa?: boolean;
      versionActual?: number;
      actualizadoPorUsuarioId: string;
    };
    newVersionRow: Omit<TemplateVersionRecord, 'creadoPorNombre'> | null;
    now: string;
  }): Promise<TemplateWithVersions | null>;
}

/* ------------------------------------ Envíos, Intentos y Control ------------------------------------ */

export interface DeliveryRecord {
  id: string;
  facturaId: string | null;
  clienteId: string | null;
  personaContactoId: string | null;
  plantillaId: string | null;
  plantillaVersion: number | null;
  tareaBatchId: string | null;
  claveAviso: ClaveAviso;
  claveIdempotencia: string | null;
  canal: CanalEnvio;
  nombreDestinatario: string;
  destinatario: string;
  idiomaAplicado: IdiomaPlantilla;
  asuntoRenderizado: string | null;
  contenidoRenderizado: string;
  estado: EstadoEnvio;
  fechaProgramada: BusinessDate;
  aplazadoDesdeFecha: BusinessDate | null;
  fechaEnvio: string | null;
  numeroIntentos: number;
  resultadoEntrega: string | null;
  whatsappContingenciaEstado: WhatsAppContingenciaEstado | null;
  esPrueba: boolean;
  iniciadoPorUsuarioId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryView extends DeliveryRecord {
  facturaNumero: string | null;
  clienteNombre: string | null;
  emailActualContacto: string | null;
  telefonoActualContacto: string | null;
}

export interface DeliveryAttemptRecord {
  id: string;
  registroEnvioId: string;
  numeroIntento: number;
  fechaIntento: string;
  tipoIntento: TipoIntento;
  canal: CanalEnvio;
  destinoUsado: string;
  resultado: ResultadoIntento;
  codigoError: string | null;
  detalleResultado: string;
  referenciaExterna: string | null;
  ejecutadoPorUsuarioId: string | null;
  createdAt: string;
}

export interface CommunicationControlRecord {
  facturaId: string;
  recordatoriosPausados: boolean;
  motivoPausa: MotivoPausaRecordatorio | null;
  detallePausa: string | null;
  pausadoEn: string | null;
  pausadoPorUsuarioId: string | null;
  fechaRevision: BusinessDate | null;
  reanudadoEn: string | null;
  reanudadoPorUsuarioId: string | null;
  updatedAt: string;
}

export interface DeliveryListFilter {
  limit: number;
  offset: number;
  estado?: EstadoEnvio | undefined;
  canal?: CanalEnvio | undefined;
  claveAviso?: ClaveAviso | undefined;
  facturaId?: string | undefined;
  clienteId?: string | undefined;
  esPrueba?: boolean | undefined;
  desde?: BusinessDate | undefined;
  hasta?: BusinessDate | undefined;
  search?: string | undefined;
}

export interface DeliveryMetrics {
  total: number;
  entregados: number;
  enviados: number;
  pendientes: number;
  fallidos: number;
  contingenciaWhatsappEnviados: number;
  aplazadosCalendario: number;
}

export interface EligibleBillingContactRecord {
  linkId: string;
  personaContactoId: string;
  nombre: string;
  email: string;
  idioma: IdiomaPlantilla;
  telefono: string | null;
  telefonoValido: boolean;
  consentimientoWhatsapp: boolean;
}

export interface ICommunicationsScopeResolver {
  findDeliveryScopeInfo(deliveryId: string): Promise<{ clienteId: string | null; esPrueba: boolean } | null>;
}

export interface IInvoiceDeliveryStatusStore {
  findInvoiceStatusFacts(invoiceId: string): Promise<{
    id: string;
    estado: string;
    estadoEntrega: EstadoEntrega;
    numeroFactura: string | null;
    fechaEmision: BusinessDate | null;
    fechaVencimiento: BusinessDate;
    importeTotalCents: number;
    saldoPendienteCents: number;
  } | null>;
  updateDeliveryStatus(invoiceId: string, estadoEntrega: EstadoEntrega, now: string): Promise<void>;
}

export interface IDeliveryRepository extends ICommunicationsScopeResolver {
  list(filter: DeliveryListFilter, scope: AccessScopeFilter): Promise<{ items: DeliveryView[]; total: number; metrics: DeliveryMetrics }>;
  findViewById(id: string): Promise<DeliveryView | null>;
  findByInvoiceId(facturaId: string): Promise<DeliveryView[]>;
  findEmailInvoiceDeliveriesForStatus(facturaId: string): Promise<Array<{ claveAviso: ClaveAviso; canal: CanalEnvio; estado: EstadoEnvio; esPrueba: boolean }>>;
  findAttemptsByDeliveryIds(deliveryIds: readonly string[]): Promise<Map<string, DeliveryAttemptRecord[]>>;
  insertDelivery(record: DeliveryRecord): Promise<void>;
  updateDeliveryProgress(
    id: string,
    changes: {
      estado?: EstadoEnvio;
      fechaProgramada?: BusinessDate;
      aplazadoDesdeFecha?: BusinessDate | null;
      fechaEnvio?: string | null;
      numeroIntentos?: number;
      resultadoEntrega?: string | null;
      whatsappContingenciaEstado?: WhatsAppContingenciaEstado | null;
    },
    now: string,
  ): Promise<void>;
  appendAttempt(attempt: DeliveryAttemptRecord): Promise<void>;
  getNextAttemptNumber(registroEnvioId: string): Promise<number>;
  findEligibleBillingContacts(clienteId: string): Promise<EligibleBillingContactRecord[]>;
  findContactLinkForClient(clienteId: string, personaContactoId: string): Promise<EligibleBillingContactRecord | null>;
  getCommunicationControl(facturaId: string): Promise<CommunicationControlRecord | null>;
  upsertCommunicationControl(record: CommunicationControlRecord): Promise<CommunicationControlRecord>;
  pauseRemindersOnBounceIfNotPaused(facturaId: string, detail: string, now: string): Promise<boolean>;
}
