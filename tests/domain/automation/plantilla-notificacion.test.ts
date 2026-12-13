import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TEMPLATE_VARIABLES,
  assertValidTemplateContent,
  buildSampleTemplateContext,
  formatTemplateAmount,
  renderTemplate,
  resolveTemplateForLanguage,
  validateTemplateContent,
} from '../../../src/domain/automation/plantilla-notificacion';
import { UnprocessableEntityError } from '../../../src/shared/errors';
import { cents } from '../../../src/shared/money';
import { IDIOMA_PLANTILLA_VALUES } from '../../../src/shared/communications';
import { IDIOMA_CONTACTO_VALUES } from '../../../src/infrastructure/db/schema/clients';

describe('PlantillaNotificacion — validación, renderizado y fallback de idioma (FR-79, FR-80, RB-32)', () => {
  it('acepta todas las variables de ALLOWED_TEMPLATE_VARIABLES y extrae las usadas', () => {
    const body = ALLOWED_TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(' ');
    const result = validateTemplateContent('Factura {{facturaNumero}}', body);
    expect(result.valid).toBe(true);
    expect(result.variablesInvalidas).toEqual([]);
    expect(result.erroresSintaxis).toEqual([]);
    expect(result.variablesUsadas).toHaveLength(ALLOWED_TEMPLATE_VARIABLES.length);
  });

  it('rechaza deterministamente (422) variables desconocidas o internas (RB-32) y llaves desbalanceadas', () => {
    const unknown = validateTemplateContent('Asunto', 'Hola {{comentarioInterno}} y {{foo}}');
    expect(unknown.valid).toBe(false);
    expect(unknown.variablesInvalidas).toEqual(['comentarioInterno', 'foo']);
    expect(() => assertValidTemplateContent('Asunto', 'Hola {{comentarioInterno}}')).toThrow(UnprocessableEntityError);

    const unclosed = validateTemplateContent(null, 'Hola {{clienteNombre sin cerrar');
    expect(unclosed.valid).toBe(false);
    expect(unclosed.erroresSintaxis.length).toBeGreaterThan(0);
    expect(() => assertValidTemplateContent(null, 'Hola {{clienteNombre')).toThrow(UnprocessableEntityError);

    const unopened = validateTemplateContent(null, 'Hola clienteNombre}} suelta');
    expect(unopened.valid).toBe(false);
    expect(unopened.erroresSintaxis.length).toBeGreaterThan(0);
    expect(() => assertValidTemplateContent(null, 'Hola clienteNombre}}')).toThrow(UnprocessableEntityError);
  });

  it('formatea importes desde céntimos enteros sin coma flotante y renderiza de forma determinista', () => {
    expect(formatTemplateAmount(cents(163350), 'EUR')).toBe('1.633,50 EUR');
    expect(formatTemplateAmount(cents(0), 'USD')).toBe('0,00 USD');
    expect(formatTemplateAmount(cents(10000050), 'CHF')).toBe('100.000,50 CHF');

    const ctx = buildSampleTemplateContext({
      contactoNombre: 'Marta Roldán',
      facturaNumero: 'FAC-2026-000001',
      facturaImporteTotal: formatTemplateAmount(cents(163350), 'EUR'),
    });
    const rendered = renderTemplate(
      'Factura {{facturaNumero}} — {{emisorNombre}}',
      'Hola {{contactoNombre}}, total {{facturaImporteTotal}}.',
      ctx,
    );
    expect(rendered.asuntoRenderizado).toBe('Factura FAC-2026-000001 — TurbineH Energía y Servicios S.L.');
    expect(rendered.contenidoRenderizado).toBe('Hola Marta Roldán, total 1.633,50 EUR.');
  });

  it('resuelve idioma preferido si activo, hace fallback a "es" si falta o está inactivo, y lanza 422 si no hay ninguno', () => {
    const candidates = [
      { id: 't-es', codigo: 'FACTURA_EMITIDA' as const, canal: 'EMAIL' as const, idioma: 'es' as const, activa: true },
      { id: 't-en', codigo: 'FACTURA_EMITIDA' as const, canal: 'EMAIL' as const, idioma: 'en' as const, activa: true },
      { id: 't-fr-off', codigo: 'FACTURA_EMITIDA' as const, canal: 'EMAIL' as const, idioma: 'fr' as const, activa: false },
    ];

    const enMatch = resolveTemplateForLanguage(candidates, 'FACTURA_EMITIDA', 'EMAIL', 'en');
    expect(enMatch.template.id).toBe('t-en');
    expect(enMatch.idiomaAplicado).toBe('en');
    expect(enMatch.usedFallback).toBe(false);

    const frFallback = resolveTemplateForLanguage(candidates, 'FACTURA_EMITIDA', 'EMAIL', 'fr');
    expect(frFallback.template.id).toBe('t-es');
    expect(frFallback.idiomaAplicado).toBe('es');
    expect(frFallback.usedFallback).toBe(true);

    const deFallback = resolveTemplateForLanguage(candidates, 'FACTURA_EMITIDA', 'EMAIL', 'de');
    expect(deFallback.template.id).toBe('t-es');
    expect(deFallback.usedFallback).toBe(true);

    expect(() =>
      resolveTemplateForLanguage(
        [{ id: 't-en', codigo: 'FACTURA_EMITIDA', canal: 'EMAIL', idioma: 'en', activa: true }],
        'FACTURA_EMITIDA',
        'EMAIL',
        'de',
      ),
    ).toThrow(UnprocessableEntityError);
  });

  it('los idiomas de plantilla compartidos coinciden exactamente con los idiomas de contacto del esquema D1', () => {
    expect([...IDIOMA_PLANTILLA_VALUES]).toEqual([...IDIOMA_CONTACTO_VALUES]);
  });
});
