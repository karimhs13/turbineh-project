import type { EstadoCliente } from '../clients/client-state';
import type { AlcanceAnonimizacion } from '../../shared/schemas/governance';

/**
 * Motor determinista RGPD / CU-54 (`RB-10`, `RB-28`, `A-16`, `Q-08`):
 * - Delimita vínculos N:M cuando una `PersonaContacto` representa a varias empresas.
 * - Evalúa deuda pendiente (`EMITIDA`/`VENCIDA`) para conservar el mínimo de datos fiscales
 *   justificados para recobro o ejecutar anonimización operativa completa.
 * - Garantiza que `facturas`, `documentos` (PDFs en R2), `registros_envio` y `registros_auditoria`
 *   nunca se modifican ni eliminan.
 */

export interface GdprOtherCompanyLink {
  clienteId: string;
  clienteNombre: string;
}

export interface GdprImpactInput {
  alcance: AlcanceAnonimizacion;
  clienteId: string;
  clienteNombre: string;
  personaContactoId: string | null;
  personaContactoNombre: string | null;
  /** Suma de `saldo_pendiente_cents` en facturas `EMITIDA`/`VENCIDA` del cliente. */
  deudaPendienteCents: number;
  facturasConDeudaCount: number;
  facturasPreservadasCount: number;
  documentosPdfPreservadosCount: number;
  /** Vínculos activos de la persona de contacto en OTRAS empresas distintas de `clienteId`. */
  otherActiveCompanyLinks: readonly GdprOtherCompanyLink[];
  /** Contactos exclusivos del cliente (solo vinculados a `clienteId` y a ninguna otra empresa). */
  exclusiveClientContactCount: number;
  /** Contactos del cliente que también están vinculados a otras empresas. */
  sharedClientContactCount: number;
  /** Suscripciones en `ACTIVA`, `SUSPENDIDA` o `PENDIENTE` que se detendrán si `alcance = 'CLIENTE'`. */
  activeSubscriptionsCount: number;
}

export interface GdprImpactEvaluation {
  deudaPendienteCents: number;
  facturasConDeudaCount: number;
  facturasPreservadasCount: number;
  documentosPdfPreservadosCount: number;
  datosMinimosRecobroConservados: boolean;
  anonymizeGlobalContact: boolean;
  vinculosAjenosPreservados: number;
  empresasAjenasPreservadas: GdprOtherCompanyLink[];
  suscripcionesADetenerCount: number;
  nuevoEstadoCliente: EstadoCliente | null;
  camposAAnonimizar: string[];
  advertencias: string[];
}

export function evaluateGdprImpact(input: GdprImpactInput): GdprImpactEvaluation {
  const advertencias: string[] = [
    'Las facturas emitidas, sus snapshots fiscales, los PDFs legales en R2, los registros de envío y el registro de auditoría permanecerán 100 % intactos por obligación legal (RB-10, RB-28, Q-08).',
  ];

  if (input.alcance === 'CONTACTO_EN_CLIENTE') {
    const vinculosAjenosPreservados = input.otherActiveCompanyLinks.length;
    const anonymizeGlobalContact = vinculosAjenosPreservados === 0;
    const camposAAnonimizar = ['clientes_contactos.activo', 'clientes_contactos.consentimiento_whatsapp'];

    if (anonymizeGlobalContact) {
      camposAAnonimizar.push(
        'personas_contacto.nombre',
        'personas_contacto.email',
        'personas_contacto.telefono',
        'personas_contacto.activo',
        'personas_contacto.fecha_anonimizacion',
      );
    } else {
      advertencias.push(
        `El contacto mantiene ${vinculosAjenosPreservados} vínculo(s) activo(s) en otras empresas: se desactivará solo su vínculo en "${input.clienteNombre}" y se preservará intacta su ficha global (CU-54).`,
      );
    }

    return {
      deudaPendienteCents: input.deudaPendienteCents,
      facturasConDeudaCount: input.facturasConDeudaCount,
      facturasPreservadasCount: input.facturasPreservadasCount,
      documentosPdfPreservadosCount: input.documentosPdfPreservadosCount,
      datosMinimosRecobroConservados: false,
      anonymizeGlobalContact,
      vinculosAjenosPreservados,
      empresasAjenasPreservadas: [...input.otherActiveCompanyLinks],
      suscripcionesADetenerCount: 0,
      nuevoEstadoCliente: null,
      camposAAnonimizar,
      advertencias,
    };
  }

  if (input.alcance === 'CONTACTO_GLOBAL') {
    const camposAAnonimizar = [
      'clientes_contactos.activo (todos los vínculos)',
      'clientes_contactos.consentimiento_whatsapp (todos los vínculos)',
      'personas_contacto.nombre',
      'personas_contacto.email',
      'personas_contacto.telefono',
      'personas_contacto.activo',
      'personas_contacto.fecha_anonimizacion',
    ];
    if (input.otherActiveCompanyLinks.length > 0) {
      advertencias.push(
        `La supresión global desactivará también los vínculos de este contacto en ${input.otherActiveCompanyLinks.length} empresa(s) adicional(es).`,
      );
    }
    return {
      deudaPendienteCents: input.deudaPendienteCents,
      facturasConDeudaCount: input.facturasConDeudaCount,
      facturasPreservadasCount: input.facturasPreservadasCount,
      documentosPdfPreservadosCount: input.documentosPdfPreservadosCount,
      datosMinimosRecobroConservados: false,
      anonymizeGlobalContact: true,
      vinculosAjenosPreservados: 0,
      empresasAjenasPreservadas: [],
      suscripcionesADetenerCount: 0,
      nuevoEstadoCliente: null,
      camposAAnonimizar,
      advertencias,
    };
  }

  // Alcance CLIENTE
  const hasDebt = input.deudaPendienteCents > 0;
  const datosMinimosRecobroConservados = hasDebt;
  const nuevoEstadoCliente: EstadoCliente = hasDebt ? 'BAJA_SOLICITADA' : 'INACTIVO';
  const camposAAnonimizar: string[] = ['clientes.notas_comerciales', 'clientes.web'];

  if (input.activeSubscriptionsCount > 0) {
    advertencias.push(
      `Se detendrán automáticamente ${input.activeSubscriptionsCount} suscripción(es) vigente(s) sin condonar deuda previa (RB-18).`,
    );
  }

  if (hasDebt) {
    advertencias.push(
      'Existe deuda pendiente en facturas emitidas/vencidas: se conservan los datos fiscales mínimos (razón social e ID fiscal) y el contacto de facturación justificado para el recobro (RB-10, Q-08).',
    );
  } else {
    camposAAnonimizar.push('clientes.nombre');
    if (input.exclusiveClientContactCount > 0) {
      camposAAnonimizar.push(
        `personas_contacto (exclusivos: ${input.exclusiveClientContactCount})`,
        'clientes_contactos.activo',
      );
    }
    if (input.sharedClientContactCount > 0) {
      advertencias.push(
        `Se preservará la ficha global de ${input.sharedClientContactCount} contacto(s) compartido(s) con otras empresas, desactivando únicamente su vínculo con este cliente (CU-54).`,
      );
    }
  }

  return {
    deudaPendienteCents: input.deudaPendienteCents,
    facturasConDeudaCount: input.facturasConDeudaCount,
    facturasPreservadasCount: input.facturasPreservadasCount,
    documentosPdfPreservadosCount: input.documentosPdfPreservadosCount,
    datosMinimosRecobroConservados,
    anonymizeGlobalContact: !hasDebt && input.exclusiveClientContactCount > 0,
    vinculosAjenosPreservados: input.sharedClientContactCount,
    empresasAjenasPreservadas: [...input.otherActiveCompanyLinks],
    suscripcionesADetenerCount: input.activeSubscriptionsCount,
    nuevoEstadoCliente,
    camposAAnonimizar,
    advertencias,
  };
}

export interface AnonymizedContactFields {
  nombre: string;
  email: string;
  telefono: null;
  telefonoValido: false;
  activo: false;
  fechaAnonimizacion: string;
}

/** Genera campos anonimizados deterministas para `personas_contacto` usando dominio reservado `.invalid` (RFC 2606). */
export function buildAnonymizedContactFields(personaContactoId: string, nowUtc: string): AnonymizedContactFields {
  const normalizedId = personaContactoId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'anon';
  const shortId = normalizedId.slice(0, 8);
  return {
    nombre: `Contacto Anonimizado #${shortId}`,
    // `personas_contacto.email` es UNIQUE: el email sintético usa el id completo (nunca un prefijo, que
    // colisiona entre ids con el mismo comienzo) y el dominio reservado `.invalid` (RFC 2606).
    email: `anon-${normalizedId}@anonymized.invalid`,
    telefono: null,
    telefonoValido: false,
    activo: false,
    fechaAnonimizacion: nowUtc,
  };
}

export interface AnonymizedClientFields {
  nombre?: string;
  notasComerciales: null;
  web: null;
  estado: EstadoCliente;
  motivoEstado: string;
}

/** Genera campos anonimizados para `clientes` según existencia o ausencia de deuda pendiente (`RB-10`, `Q-08`). */
export function buildAnonymizedClientFields(clienteId: string, hasPendingDebt: boolean): AnonymizedClientFields {
  const shortId = clienteId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'anon';
  if (hasPendingDebt) {
    return {
      notasComerciales: null,
      web: null,
      estado: 'BAJA_SOLICITADA',
      motivoEstado: 'Solicitud RGPD ejecutada con conservación mínima de datos fiscales para recobro pendiente.',
    };
  }
  return {
    nombre: `Cliente Anonimizado #${shortId}`,
    notasComerciales: null,
    web: null,
    estado: 'INACTIVO',
    motivoEstado: 'Anonimización operativa completada por solicitud RGPD sin deuda pendiente.',
  };
}
