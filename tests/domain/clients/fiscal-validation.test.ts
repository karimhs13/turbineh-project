import { describe, expect, it } from 'vitest';
import {
  evaluatePhoneValidity,
  isFiscalDataComplete,
  isValidInternationalPhone,
  missingFiscalFields,
  normalizeFiscalId,
  normalizePhone,
} from '../../../src/domain/clients/fiscal-validation';
import { ValidationError } from '../../../src/shared/errors';

describe('normalizeFiscalId (FR-56, RB-19, NFR-35)', () => {
  it('normaliza espacios, guiones, puntos, barras y minúsculas', () => {
    expect(normalizeFiscalId(' b-29.000/101 ')).toBe('B29000101');
    expect(normalizeFiscalId('che-100.200.300')).toBe('CHE100200300');
    expect(normalizeFiscalId('b 29.000.101')).toBe(normalizeFiscalId('B-29000101'));
  });

  it.each([
    ['EIN EE. UU.', '12-3456789', '123456789'],
    ['UID suizo', 'CHE-100.200.300', 'CHE100200300'],
    ['VAT británico', 'GB99000404', 'GB99000404'],
    ['RFC mexicano', 'XAXX010101000', 'XAXX010101000'],
    ['CIF español', 'B-29000101', 'B29000101'],
  ])('acepta identificadores internacionales heterogéneos: %s', (_label, raw, expected) => {
    expect(normalizeFiscalId(raw)).toBe(expected);
  });

  it.each(['---', 'A-1', ' . / ', 'ab'])('rechaza %j (menos de 3 caracteres alfanuméricos tras normalizar)', (raw) => {
    expect(() => normalizeFiscalId(raw)).toThrow(ValidationError);
  });
});

describe('normalizePhone + isValidInternationalPhone (RB-09)', () => {
  it('acepta E.164 válido con o sin espacios/guiones/paréntesis', () => {
    expect(normalizePhone('+34 600-111-201')).toBe('+34600111201');
    expect(isValidInternationalPhone(normalizePhone('+34 600-111-201'))).toBe(true);
    expect(isValidInternationalPhone(normalizePhone('+41 (44) 500 12 04'))).toBe(true);
    expect(isValidInternationalPhone('+1234567')).toBe(true);
    expect(isValidInternationalPhone('+123456789012345')).toBe(true);
  });

  it.each([
    ['número local sin +', '600111201'],
    ['prefijo +0', '+0600111201'],
    ['demasiado corto', '+3412'],
    ['con letras', '+34600ABC201'],
    ['más de 15 dígitos', '+1234567890123456'],
  ])('rechaza %s', (_label, raw) => {
    expect(isValidInternationalPhone(normalizePhone(raw))).toBe(false);
  });

  it('vacío o ausente → null y no válido', () => {
    expect(normalizePhone('   ')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
    expect(isValidInternationalPhone(null)).toBe(false);
  });

  it('evaluatePhoneValidity normaliza los válidos y conserva los locales como referencia comercial no válida', () => {
    expect(evaluatePhoneValidity('+34 600 111 222')).toEqual({ telefono: '+34600111222', telefonoValido: true });
    expect(evaluatePhoneValidity('600111222')).toEqual({ telefono: '600111222', telefonoValido: false });
    expect(evaluatePhoneValidity('')).toEqual({ telefono: null, telefonoValido: false });
  });
});

describe('isFiscalDataComplete (FR-32, RB-04, NFR-35)', () => {
  const complete = {
    idFiscal: 'CHE-100.200.300',
    razonSocial: 'Helvetia Cloud Systems AG',
    direccionFiscal: 'Beispielstrasse 7',
    codigoPostal: null,
    ciudadFiscal: 'Zúrich',
    pais: 'CH',
    divisa: 'CHF',
    condicionesPagoDias: null,
  };

  it('acepta codigoPostal y condicionesPagoDias nulos (internacionalización)', () => {
    expect(isFiscalDataComplete(complete)).toBe(true);
    expect(missingFiscalFields(complete)).toEqual([]);
  });

  it.each(['idFiscal', 'razonSocial', 'direccionFiscal', 'ciudadFiscal', 'pais', 'divisa'] as const)(
    'devuelve false si falta %s',
    (field) => {
      expect(isFiscalDataComplete({ ...complete, [field]: '' })).toBe(false);
      expect(isFiscalDataComplete({ ...complete, [field]: null })).toBe(false);
      expect(missingFiscalFields({ ...complete, [field]: '  ' })).toContain(field);
    },
  );

  it('rechaza país o divisa con formato ISO inválido y datos fiscales ausentes', () => {
    expect(isFiscalDataComplete({ ...complete, pais: 'CHE' })).toBe(false);
    expect(isFiscalDataComplete({ ...complete, divisa: 'EU' })).toBe(false);
    expect(isFiscalDataComplete(null)).toBe(false);
  });
});
