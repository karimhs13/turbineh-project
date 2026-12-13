import { describe, expect, it } from 'vitest';
import {
  assertClientStateTransition,
  canCollectPendingDebtInState,
  canEmitBillingForClientState,
  canRoleExecuteTransition,
  CLIENT_STATE_TRANSITIONS,
  ESTADOS_CLIENTE,
  evaluateClientBillingReadiness,
  getClientStateTransition,
  READINESS_MESSAGES,
  requiredPermissionForTransition,
  type EstadoCliente,
  type ReadinessContact,
} from '../../../src/domain/clients/client-state';
import { AccessControlService } from '../../../src/domain/security/access-control';
import { UnprocessableEntityError } from '../../../src/shared/errors';

const READY = { fiscalCompleto: true, tieneContactoFacturacionActivo: true, bloqueos: [] };

const ALLOWED: ReadonlyArray<[EstadoCliente, EstadoCliente, boolean]> = [
  ['PENDIENTE_VALIDACION', 'ACTIVO', false],
  ['PENDIENTE_VALIDACION', 'INACTIVO', true],
  ['PENDIENTE_VALIDACION', 'BLOQUEADO', true],
  ['ACTIVO', 'BAJA_SOLICITADA', false],
  ['ACTIVO', 'BLOQUEADO', true],
  ['ACTIVO', 'INACTIVO', true],
  ['BAJA_SOLICITADA', 'ACTIVO', false],
  ['BAJA_SOLICITADA', 'INACTIVO', true],
  ['BAJA_SOLICITADA', 'BLOQUEADO', true],
  ['BLOQUEADO', 'ACTIVO', true],
  ['BLOQUEADO', 'PENDIENTE_VALIDACION', true],
  ['BLOQUEADO', 'INACTIVO', true],
  ['INACTIVO', 'PENDIENTE_VALIDACION', true],
  ['INACTIVO', 'ACTIVO', true],
];

function errorOf(fn: () => unknown): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    if (error instanceof UnprocessableEntityError) return error;
    throw error;
  }
  throw new Error('Se esperaba UnprocessableEntityError');
}

describe('Matriz de transiciones de EstadoCliente (FR-31)', () => {
  it('contiene exactamente las 14 transiciones especificadas', () => {
    expect(CLIENT_STATE_TRANSITIONS.map((r) => [r.from, r.to, r.requiresAdmin])).toEqual(ALLOWED);
  });

  it.each(ALLOWED)('permite %s → %s (con motivo y preparación cuando aplique)', (from, to) => {
    expect(() => assertClientStateTransition({ from, to, motivo: 'Motivo suficiente', readiness: READY })).not.toThrow();
  });

  const forbidden: Array<[EstadoCliente, EstadoCliente]> = [];
  for (const from of ESTADOS_CLIENTE) {
    for (const to of ESTADOS_CLIENTE) {
      if (!ALLOWED.some(([f, t]) => f === from && t === to)) forbidden.push([from, to]);
    }
  }

  it.each(forbidden)('rechaza %s → %s con 422 (incluidas auto-transiciones)', (from, to) => {
    const error = errorOf(() => assertClientStateTransition({ from, to, motivo: 'Motivo suficiente', readiness: READY }));
    expect(error.statusCode).toBe(422);
    expect(error.details).toMatchObject({ rule: 'CLIENT_STATE_TRANSITION', from, to });
  });

  it('ACTIVO → ACTIVO es una auto-transición prohibida', () => {
    expect(getClientStateTransition('ACTIVO', 'ACTIVO')).toBeNull();
    expect(errorOf(() => assertClientStateTransition({ from: 'ACTIVO', to: 'ACTIVO', motivo: null, readiness: READY })).message).toMatch(
      /ya se encuentra/,
    );
  });

  it.each(ALLOWED.filter(([from, to]) => getClientStateTransition(from, to)?.requiresMotivo))(
    'exige motivo (≥5 caracteres) en %s → %s',
    (from, to) => {
      for (const motivo of [undefined, null, '', 'abc ', '    ']) {
        const error = errorOf(() => assertClientStateTransition({ from, to, motivo, readiness: READY }));
        expect(error.details).toMatchObject({ rule: 'MOTIVO_REQUIRED' });
      }
    },
  );

  it.each([
    ['PENDIENTE_VALIDACION', 'ACTIVO'],
    ['BAJA_SOLICITADA', 'ACTIVO'],
    ['BLOQUEADO', 'ACTIVO'],
    ['INACTIVO', 'ACTIVO'],
  ] as const)('pasar %s → %s falla sin datos fiscales completos o sin contacto de facturación activo (RB-04)', (from, to) => {
    const sinFiscal = errorOf(() =>
      assertClientStateTransition({ from, to, motivo: 'Motivo válido', readiness: { ...READY, fiscalCompleto: false } }),
    );
    expect(sinFiscal.details).toMatchObject({ rule: 'RB-04', fiscalCompleto: false });
    const sinContacto = errorOf(() =>
      assertClientStateTransition({ from, to, motivo: 'Motivo válido', readiness: { ...READY, tieneContactoFacturacionActivo: false } }),
    );
    expect(sinContacto.details).toMatchObject({ rule: 'RB-04', tieneContactoFacturacionActivo: false });
  });
});

describe('Permisos por transición', () => {
  const acl = new AccessControlService();
  const lector = { id: 'l', rol: 'LECTOR' as const };

  it('LECTOR puede PENDIENTE_VALIDACION → ACTIVO y ACTIVO ↔ BAJA_SOLICITADA', () => {
    expect(canRoleExecuteTransition('LECTOR', 'PENDIENTE_VALIDACION', 'ACTIVO')).toBe(true);
    expect(canRoleExecuteTransition('LECTOR', 'ACTIVO', 'BAJA_SOLICITADA')).toBe(true);
    expect(canRoleExecuteTransition('LECTOR', 'BAJA_SOLICITADA', 'ACTIVO')).toBe(true);
    expect(requiredPermissionForTransition('ACTIVO', 'BAJA_SOLICITADA')).toBe('clients.update');
  });

  it.each([
    ['ACTIVO', 'BLOQUEADO'],
    ['ACTIVO', 'INACTIVO'],
    ['PENDIENTE_VALIDACION', 'BLOQUEADO'],
    ['INACTIVO', 'PENDIENTE_VALIDACION'],
    ['INACTIVO', 'ACTIVO'],
    ['BLOQUEADO', 'ACTIVO'],
    ['BLOQUEADO', 'PENDIENTE_VALIDACION'],
  ] as const)('LECTOR NO puede %s → %s; ADMINISTRADOR y SUPERADMINISTRADOR sí', (from, to) => {
    const permiso = requiredPermissionForTransition(from, to);
    expect(permiso).toBe('clients.update_all');
    expect(canRoleExecuteTransition('LECTOR', from, to)).toBe(false);
    expect(acl.can(lector, permiso ?? 'clients.update_all').allowed).toBe(false);
    expect(canRoleExecuteTransition('ADMINISTRADOR', from, to)).toBe(true);
    expect(canRoleExecuteTransition('SUPERADMINISTRADOR', from, to)).toBe(true);
  });

  it('una transición inexistente no tiene permiso asociado', () => {
    expect(requiredPermissionForTransition('INACTIVO', 'BAJA_SOLICITADA')).toBeNull();
    expect(canRoleExecuteTransition('SUPERADMINISTRADOR', 'INACTIVO', 'BAJA_SOLICITADA')).toBe(false);
  });
});

describe('evaluateClientBillingReadiness (FR-32, RB-04)', () => {
  const fiscal = {
    idFiscal: 'B-29000101',
    razonSocial: 'Norte Solar Energía S.L.',
    direccionFiscal: 'Calle de la Energía 12',
    codigoPostal: '29001',
    ciudadFiscal: 'Málaga',
    pais: 'ES',
    divisa: 'EUR',
    condicionesPagoDias: 30,
  };
  const contact = (overrides: Partial<ReadinessContact> = {}): ReadinessContact => ({
    rol: 'FACTURACION',
    vinculoActivo: true,
    personaActiva: true,
    fechaAnonimizacion: null,
    email: 'facturas@cliente.example',
    telefonoValido: false,
    consentimientoWhatsApp: false,
    ...overrides,
  });

  it('fiscal completo + contacto de facturación con email y sin WhatsApp → listo sin bloqueos', () => {
    const r = evaluateClientBillingReadiness({ estado: 'ACTIVO', fiscal, contactos: [contact()] });
    expect(r).toMatchObject({
      puedeActivarse: true,
      puedeFacturarRecurrente: true,
      fiscalCompleto: true,
      tieneContactoFacturacionActivo: true,
      contactosFacturacionActivosCount: 1,
      tieneEmailUtilizable: true,
      tieneWhatsAppUtilizable: false,
      bloqueos: [],
    });
  });

  it('cliente PENDIENTE_VALIDACION listo: puede activarse pero aún no facturar recurrente', () => {
    const r = evaluateClientBillingReadiness({ estado: 'PENDIENTE_VALIDACION', fiscal, contactos: [contact()] });
    expect(r.puedeActivarse).toBe(true);
    expect(r.puedeFacturarRecurrente).toBe(false);
    expect(r.bloqueos).toEqual([READINESS_MESSAGES.NOT_ACTIVE]);
  });

  it('contacto COMERCIAL activo pero 0 de FACTURACION → no puede activarse, con bloqueo explícito', () => {
    const r = evaluateClientBillingReadiness({ estado: 'PENDIENTE_VALIDACION', fiscal, contactos: [contact({ rol: 'COMERCIAL' })] });
    expect(r.puedeActivarse).toBe(false);
    expect(r.contactosFacturacionActivosCount).toBe(0);
    expect(r.bloqueos).toContain(READINESS_MESSAGES.NO_BILLING_CONTACT);
  });

  it('vínculo FACTURACION activo con persona desactivada cuenta como 0 contactos', () => {
    const r = evaluateClientBillingReadiness({ estado: 'ACTIVO', fiscal, contactos: [contact({ personaActiva: false })] });
    expect(r.contactosFacturacionActivosCount).toBe(0);
    expect(r.tieneContactoFacturacionActivo).toBe(false);
    expect(r.puedeActivarse).toBe(false);
    const inactivo = evaluateClientBillingReadiness({ estado: 'ACTIVO', fiscal, contactos: [contact({ vinculoActivo: false })] });
    expect(inactivo.contactosFacturacionActivosCount).toBe(0);
  });

  it('teléfono inválido + consentimiento → WhatsApp no utilizable con advertencia (sin bloqueo)', () => {
    const r = evaluateClientBillingReadiness({
      estado: 'ACTIVO',
      fiscal,
      contactos: [contact({ telefonoValido: false, consentimientoWhatsApp: true })],
    });
    expect(r.tieneWhatsAppUtilizable).toBe(false);
    expect(r.advertencias).toContain(READINESS_MESSAGES.WHATSAPP_INVALID_PHONE);
    expect(r.bloqueos).toEqual([]);
  });

  it('teléfono válido + consentimiento → WhatsApp utilizable', () => {
    const r = evaluateClientBillingReadiness({
      estado: 'ACTIVO',
      fiscal,
      contactos: [contact({ telefonoValido: true, consentimientoWhatsApp: true })],
    });
    expect(r.tieneWhatsAppUtilizable).toBe(true);
    expect(r.advertencias).toEqual([]);
  });

  it('sin email utilizable (anonimizado) → advertencia de entrega sin bloquear la generación contable', () => {
    const r = evaluateClientBillingReadiness({
      estado: 'ACTIVO',
      fiscal,
      contactos: [contact({ fechaAnonimizacion: '2026-12-01T00:00:00.000Z' })],
    });
    expect(r.puedeActivarse).toBe(true);
    expect(r.tieneEmailUtilizable).toBe(false);
    expect(r.advertencias).toContain(READINESS_MESSAGES.NO_EMAIL);
  });

  it('datos fiscales incompletos → bloqueo indicando los campos ausentes', () => {
    const r = evaluateClientBillingReadiness({ estado: 'ACTIVO', fiscal: { ...fiscal, razonSocial: '' }, contactos: [contact()] });
    expect(r.fiscalCompleto).toBe(false);
    expect(r.puedeActivarse).toBe(false);
    expect(r.bloqueos.join(' ')).toMatch(/razón social/);
  });
});

describe('Facturación y cobro por estado (RB-06, RB-18)', () => {
  it.each(ESTADOS_CLIENTE)('%s', (estado) => {
    expect(canEmitBillingForClientState(estado)).toBe(estado === 'ACTIVO');
    expect(canCollectPendingDebtInState(estado)).toBe(true);
  });
});
