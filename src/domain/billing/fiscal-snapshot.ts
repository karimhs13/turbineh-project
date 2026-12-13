import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import { isFiscalDataComplete } from '../clients/fiscal-validation';
import { READINESS_MESSAGES, type ClientBillingReadiness, type EstadoCliente } from '../clients/client-state';

/**
 * Snapshot fiscal inmutable de emisión (RB-12, NFR-33) y evaluación combinada de bloqueos y advertencias
 * previos a la emisión (FR-31, FR-32, FR-58, RB-04). Funciones puras: no acceden a D1 ni a HTTP.
 */

export interface EmisorFiscalData {
  nombreEmpresa: string;
  identificacionFiscal: string;
  direccionFiscal: string;
  codigoPostal: string | null;
  ciudad: string;
  pais: string;
  emailContacto: string;
  telefonoContacto: string | null;
}

export interface ReceptorSource {
  clienteId: string;
  nombreComercial: string;
  fiscal: {
    idFiscal: string;
    razonSocial: string;
    direccionFiscal: string;
    codigoPostal: string | null;
    ciudadFiscal: string;
    pais: string;
    divisa: string;
  } | null;
}

export interface FiscalEmissionSnapshot {
  version: 1;
  generadoEn: string;
  emisor: EmisorFiscalData;
  receptor: {
    clienteId: string;
    nombreComercial: string;
    razonSocial: string;
    idFiscal: string;
    direccionFiscal: string;
    codigoPostal: string | null;
    ciudad: string;
    pais: string;
    divisa: string;
  };
}

/**
 * Construye el snapshot JSON congelado (emisor + receptor). Copia por valor todos los campos: cambios
 * posteriores en `ConfiguracionEmisor` o en los datos fiscales del cliente nunca alteran una factura emitida.
 */
export function buildFiscalEmissionSnapshot(emisor: EmisorFiscalData, receptor: ReceptorSource, generadoEn: string): FiscalEmissionSnapshot {
  const fiscal = receptor.fiscal;
  if (fiscal === null || !isFiscalDataComplete(fiscal)) {
    throw new UnprocessableEntityError('No se puede congelar el snapshot fiscal: los datos fiscales del cliente están incompletos (RB-04).', {
      details: { rule: 'RB-04', clienteId: receptor.clienteId },
    });
  }
  return {
    version: 1,
    generadoEn,
    emisor: { ...emisor },
    receptor: {
      clienteId: receptor.clienteId,
      nombreComercial: receptor.nombreComercial,
      razonSocial: fiscal.razonSocial,
      idFiscal: fiscal.idFiscal,
      direccionFiscal: fiscal.direccionFiscal,
      codigoPostal: fiscal.codigoPostal,
      ciudad: fiscal.ciudadFiscal,
      pais: fiscal.pais,
      divisa: fiscal.divisa,
    },
  };
}

/** Serialización estable del snapshot (orden de claves fijo por construcción). */
export function serializeFiscalSnapshot(snapshot: FiscalEmissionSnapshot): string {
  return JSON.stringify(snapshot);
}

/* ------------------------------------------------------------------------------------------------
 * Bloqueos y advertencias previos a la emisión
 * ---------------------------------------------------------------------------------------------- */

export type EmissionBlockCode =
  | 'CLIENTE_NO_ACTIVO'
  | 'DATOS_FISCALES_INCOMPLETOS'
  | 'SIN_CONTACTO_FACTURACION'
  | 'SIN_LINEAS'
  | 'VENCIMIENTO_ANTERIOR_EMISION'
  | 'SIN_SERIE_ACTIVA'
  | 'TASA_CAMBIO_AUSENTE'
  | 'PERIODO_CERRADO'
  | 'APROBACION_REQUERIDA'
  | 'ESTADO_NO_EMITIBLE';

export type EmissionWarningCode = 'SIN_EMAIL_UTILIZABLE' | 'WHATSAPP_TELEFONO_INVALIDO';

export interface EmissionIssue<C extends string> {
  codigo: C;
  mensaje: string;
}

export interface EmissionReadiness {
  puedeEmitir: boolean;
  bloqueos: EmissionIssue<EmissionBlockCode>[];
  advertencias: EmissionIssue<EmissionWarningCode>[];
}

export interface EmissionReadinessInput {
  cliente: { estado: EstadoCliente; readiness: ClientBillingReadiness };
  lineasCount: number;
  fechaEmision: BusinessDate;
  fechaVencimiento: BusinessDate;
  serieDisponible: boolean;
  /** `true` si la divisa coincide con la base o existe tasa histórica aplicable. */
  tasaDisponible: boolean;
  periodoAbierto: boolean;
  divisa: string;
  monedaBase: string;
}

/**
 * Evalúa los requisitos de emisión independientes del estado de la factura. Los bloqueos ligados al
 * ciclo de vida (aprobación pendiente, estado no emitible) los decide el patrón State (`IFacturaState`).
 * Las advertencias (p. ej. sin correo utilizable, FR-32) nunca impiden emitir: la entrega queda PENDIENTE.
 */
export function evaluateEmissionReadiness(input: EmissionReadinessInput): EmissionReadiness {
  const bloqueos: EmissionIssue<EmissionBlockCode>[] = [];
  const { readiness } = input.cliente;

  if (input.cliente.estado !== 'ACTIVO') {
    bloqueos.push({
      codigo: 'CLIENTE_NO_ACTIVO',
      mensaje: `El cliente está en estado ${input.cliente.estado}: solo un cliente ACTIVO admite nueva facturación (FR-31, RB-06).`,
    });
  }
  if (!readiness.fiscalCompleto) {
    bloqueos.push({ codigo: 'DATOS_FISCALES_INCOMPLETOS', mensaje: 'Los datos fiscales del cliente están incompletos (RB-04).' });
  }
  if (!readiness.tieneContactoFacturacionActivo) {
    bloqueos.push({ codigo: 'SIN_CONTACTO_FACTURACION', mensaje: `${READINESS_MESSAGES.NO_BILLING_CONTACT} (RB-04)` });
  }
  if (input.lineasCount < 1) {
    bloqueos.push({ codigo: 'SIN_LINEAS', mensaje: 'La factura debe contener al menos una línea.' });
  }
  if (compareBusinessDates(input.fechaVencimiento, input.fechaEmision) < 0) {
    bloqueos.push({
      codigo: 'VENCIMIENTO_ANTERIOR_EMISION',
      mensaje: `La fecha de vencimiento (${input.fechaVencimiento}) es anterior a la fecha de emisión (${input.fechaEmision}).`,
    });
  }
  if (!input.serieDisponible) {
    bloqueos.push({
      codigo: 'SIN_SERIE_ACTIVA',
      mensaje: `No existe una serie de numeración FACTURA activa para el año ${input.fechaEmision.slice(0, 4)} (FR-51).`,
    });
  }
  if (!input.tasaDisponible) {
    bloqueos.push({
      codigo: 'TASA_CAMBIO_AUSENTE',
      mensaje: `No hay tasa de cambio histórica ${input.divisa} → ${input.monedaBase} registrada en o antes del ${input.fechaEmision} (FR-30).`,
    });
  }
  if (!input.periodoAbierto) {
    bloqueos.push({ codigo: 'PERIODO_CERRADO', mensaje: `El periodo contable de ${input.fechaEmision} está cerrado (RB-08).` });
  }

  const advertencias: EmissionIssue<EmissionWarningCode>[] = [];
  if (!readiness.tieneEmailUtilizable) {
    advertencias.push({
      codigo: 'SIN_EMAIL_UTILIZABLE',
      mensaje: 'El cliente no tiene un correo electrónico de facturación utilizable: la factura se emitirá con entrega PENDIENTE (FR-32).',
    });
  }
  if (readiness.advertencias.includes(READINESS_MESSAGES.WHATSAPP_INVALID_PHONE)) {
    advertencias.push({ codigo: 'WHATSAPP_TELEFONO_INVALIDO', mensaje: READINESS_MESSAGES.WHATSAPP_INVALID_PHONE });
  }

  return { puedeEmitir: bloqueos.length === 0, bloqueos, advertencias };
}
