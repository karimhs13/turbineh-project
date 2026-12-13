import { describe, expect, it } from 'vitest';
import {
  applyWhatsAppConsent,
  assertBillingContactInvariant,
  assertWhatsAppConsentAllowed,
  clientsOutsideScope,
  RB05_MESSAGE,
  RB09_MESSAGE,
} from '../../../src/domain/clients/contact-rules';
import { isReservedTagName, normalizeTagName, RB31_MESSAGE, validateTagName } from '../../../src/domain/clients/tag-rules';
import { UnprocessableEntityError } from '../../../src/shared/errors';

function catch422(fn: () => unknown): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    if (error instanceof UnprocessableEntityError) return error;
    throw error;
  }
  throw new Error('Se esperaba UnprocessableEntityError (422)');
}

describe('RB-05 — único contacto de facturación activo', () => {
  it('permite desactivar o cambiar el rol cuando el cliente ACTIVO tiene 2 contactos de facturación activos', () => {
    expect(() => assertBillingContactInvariant({ clienteId: 'c1', estadoCliente: 'ACTIVO', countBefore: 2, countAfter: 1 })).not.toThrow();
  });

  it('bloquea (422) cuando solo queda 1 en un cliente ACTIVO', () => {
    const error = catch422(() => assertBillingContactInvariant({ clienteId: 'c1', estadoCliente: 'ACTIVO', countBefore: 1, countAfter: 0 }));
    expect(error.statusCode).toBe(422);
    expect(error.message).toBe(RB05_MESSAGE);
    expect(error.details).toEqual({ rule: 'RB-05', affectedClientIds: ['c1'] });
  });

  it.each(['PENDIENTE_VALIDACION', 'INACTIVO', 'BAJA_SOLICITADA', 'BLOQUEADO'] as const)(
    'permite desactivar el único contacto de facturación si el cliente está %s',
    (estadoCliente) => {
      expect(() => assertBillingContactInvariant({ clienteId: 'c1', estadoCliente, countBefore: 1, countAfter: 0 })).not.toThrow();
    },
  );

  it('evalúa todos los clientes afectados por una desactivación global y lista solo los que violan la regla', () => {
    const error = catch422(() =>
      assertBillingContactInvariant([
        { clienteId: 'ok', estadoCliente: 'ACTIVO', countBefore: 3, countAfter: 2 },
        { clienteId: 'malo', estadoCliente: 'ACTIVO', countBefore: 1, countAfter: 0 },
        { clienteId: 'pendiente', estadoCliente: 'PENDIENTE_VALIDACION', countBefore: 1, countAfter: 0 },
      ]),
    );
    expect(error.details).toEqual({ rule: 'RB-05', affectedClientIds: ['malo'] });
  });
});

describe('RB-09 — consentimiento de WhatsApp', () => {
  const now = '2026-12-10T10:00:00.000Z';

  it('bloquea activar consentimiento si telefonoValido === false', () => {
    const error = catch422(() => assertWhatsAppConsentAllowed(false, true));
    expect(error.message).toBe(RB09_MESSAGE);
    expect(error.details).toEqual({ rule: 'RB-09' });
    expect(() => applyWhatsAppConsent({ consentimientoWhatsApp: false, fechaConsentimiento: null }, true, false, now)).toThrow(
      UnprocessableEntityError,
    );
  });

  it('permite activarlo con teléfono válido registrando fechaConsentimiento UTC', () => {
    const result = applyWhatsAppConsent({ consentimientoWhatsApp: false, fechaConsentimiento: null }, true, true, now);
    expect(result).toEqual({ consentimientoWhatsApp: true, fechaConsentimiento: now, changed: true });
    expect(result.fechaConsentimiento).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('conserva la fecha original si ya estaba consentido', () => {
    const previous = '2026-09-01T10:00:00.000Z';
    expect(applyWhatsAppConsent({ consentimientoWhatsApp: true, fechaConsentimiento: previous }, true, true, now)).toEqual({
      consentimientoWhatsApp: true,
      fechaConsentimiento: previous,
      changed: false,
    });
  });

  it('permite revocarlo (false) limpiando fechaConsentimiento, incluso con teléfono inválido', () => {
    expect(applyWhatsAppConsent({ consentimientoWhatsApp: true, fechaConsentimiento: now }, false, false, now)).toEqual({
      consentimientoWhatsApp: false,
      fechaConsentimiento: null,
      changed: true,
    });
    expect(() => assertWhatsAppConsentAllowed(false, false)).not.toThrow();
  });
});

describe('Contacto compartido entre carteras', () => {
  it('devuelve los clientes vinculados que quedan fuera del alcance del actor (sin duplicados)', () => {
    const accesibles = new Set(['propio']);
    expect(clientsOutsideScope(['propio', 'ajeno', 'ajeno'], (id) => accesibles.has(id))).toEqual(['ajeno']);
    expect(clientsOutsideScope(['propio'], (id) => accesibles.has(id))).toEqual([]);
    expect(clientsOutsideScope([], () => false)).toEqual([]);
  });
});

describe('RB-31 — etiquetas operativas vs. estados contables', () => {
  it('normalizeTagName elimina acentos, mayusculiza y unifica separadores', () => {
    expect(normalizeTagName(' Pendiente-validación ')).toBe('PENDIENTE_VALIDACION');
    expect(normalizeTagName('Atención preferente')).toBe('ATENCION_PREFERENTE');
  });

  it.each(['Actívo', 'ACTIVO', 'pendiente validacion', 'pagada', 'Incobrable', 'Borrador', 'baja-solicitada'])(
    'validateTagName rechaza %j con 422',
    (nombre) => {
      const error = catch422(() => validateTagName(nombre));
      expect(error.message).toBe(RB31_MESSAGE);
      expect(error.details).toEqual({ rule: 'RB-31' });
      expect(isReservedTagName(nombre)).toBe(true);
    },
  );

  it.each([
    ['VIP', 'VIP'],
    ['Internacional', 'INTERNACIONAL'],
    ['Cliente clave', 'CLIENTE_CLAVE'],
    ['Seguimiento Q4', 'SEGUIMIENTO_Q4'],
  ])('validateTagName acepta %j y devuelve su forma normalizada', (nombre, normalizado) => {
    expect(validateTagName(nombre)).toBe(normalizado);
    expect(isReservedTagName(nombre)).toBe(false);
  });
});
