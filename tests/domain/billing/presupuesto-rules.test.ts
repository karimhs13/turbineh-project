import { describe, expect, it } from 'vitest';
import {
  assertConvertible,
  assertPresupuestoEditable,
  ESTADOS_PRESUPUESTO,
  isCaducadoPorFecha,
  operacionesPermitidasPresupuesto,
  PRESUPUESTO_OPERACIONES,
  transicionPresupuesto,
  type EstadoPresupuesto,
} from '../../../src/domain/billing/presupuesto-rules';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { ConflictError, UnprocessableEntityError } from '../../../src/shared/errors';

const bd = parseBusinessDate;
const TODAY = bd('2026-12-11');
const NOW = '2026-12-11T10:00:00.000Z';
const ctx = (extra: { evidenciaAceptacion?: string; motivo?: string } = {}) => ({ today: TODAY, now: NOW, actorId: 'lucia', ...extra });
const quote = (estado: EstadoPresupuesto, fechaValidez = '2027-01-31') => ({ estado, fechaValidez: bd(fechaValidez) });

function rule(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    return (error as UnprocessableEntityError).details?.['rule'];
  }
  throw new Error('Se esperaba un 422');
}

describe('Presupuesto — transiciones válidas', () => {
  it('BORRADOR → ENVIADO registra la fecha de envío', () => {
    expect(transicionPresupuesto(quote('BORRADOR'), 'enviar', ctx())).toEqual({
      accion: 'enviar',
      from: 'BORRADOR',
      to: 'ENVIADO',
      cambios: { estado: 'ENVIADO', fechaEnvio: NOW },
      motivo: null,
    });
  });

  it('ENVIADO → ACEPTADO exige evidencia y registra resolución', () => {
    const t = transicionPresupuesto(quote('ENVIADO'), 'aceptar', ctx({ evidenciaAceptacion: '  Pedido firmado ref. 123  ' }));
    expect(t).toMatchObject({
      to: 'ACEPTADO',
      cambios: { estado: 'ACEPTADO', evidenciaAceptacion: 'Pedido firmado ref. 123', fechaResolucion: NOW, resueltoPorUsuarioId: 'lucia' },
    });
  });

  it('la aceptación el mismo día de la fecha de validez sigue siendo válida', () => {
    expect(transicionPresupuesto(quote('ENVIADO', '2026-12-11'), 'aceptar', ctx({ evidenciaAceptacion: 'Email de conformidad' })).to).toBe('ACEPTADO');
  });

  it.each(['BORRADOR', 'ENVIADO'] as const)('%s → RECHAZADO (con motivo) y → CADUCADO', (estado) => {
    expect(transicionPresupuesto(quote(estado), 'rechazar', ctx({ motivo: 'Precio fuera de presupuesto' }))).toMatchObject({
      to: 'RECHAZADO',
      cambios: { motivoRechazo: 'Precio fuera de presupuesto' },
    });
    expect(transicionPresupuesto(quote(estado), 'caducar', ctx()).to).toBe('CADUCADO');
  });
});

describe('Presupuesto — transiciones inválidas y bloqueos', () => {
  it('no se puede aceptar un presupuesto que no ha sido enviado', () => {
    expect(rule(() => transicionPresupuesto(quote('BORRADOR'), 'aceptar', ctx({ evidenciaAceptacion: 'Evidencia válida' })))).toBe('QUOTE_STATE_TRANSITION');
  });

  it.each(['ACEPTADO', 'RECHAZADO', 'CADUCADO'] as const)('%s rechaza enviar, aceptar, rechazar y caducar', (estado) => {
    for (const accion of ['enviar', 'aceptar', 'rechazar', 'caducar'] as const) {
      expect(rule(() => transicionPresupuesto(quote(estado), accion, ctx({ evidenciaAceptacion: 'Evidencia', motivo: 'Motivo válido' })))).toBe(
        'QUOTE_STATE_TRANSITION',
      );
    }
  });

  it('bloquea la aceptación si el presupuesto ya caducó por fecha', () => {
    expect(rule(() => transicionPresupuesto(quote('ENVIADO', '2026-12-10'), 'aceptar', ctx({ evidenciaAceptacion: 'Email del cliente' })))).toBe(
      'QUOTE_EXPIRED',
    );
  });

  it('bloquea la aceptación con evidencia de menos de 5 caracteres', () => {
    expect(rule(() => transicionPresupuesto(quote('ENVIADO'), 'aceptar', ctx({ evidenciaAceptacion: ' ok ' })))).toBe('EVIDENCIA_REQUERIDA');
    expect(rule(() => transicionPresupuesto(quote('ENVIADO'), 'aceptar', ctx()))).toBe('EVIDENCIA_REQUERIDA');
  });

  it('bloquea el rechazo sin motivo suficiente', () => {
    expect(rule(() => transicionPresupuesto(quote('ENVIADO'), 'rechazar', ctx({ motivo: 'no' })))).toBe('MOTIVO_REQUIRED');
  });

  it('solo BORRADOR admite edición', () => {
    expect(() => assertPresupuestoEditable('BORRADOR')).not.toThrow();
    for (const estado of ['ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CADUCADO'] as const) {
      expect(rule(() => assertPresupuestoEditable(estado))).toBe('QUOTE_STATE_TRANSITION');
    }
  });
});

describe('Presupuesto — conversión 1:1 a factura puntual (RB-34)', () => {
  it('solo un presupuesto ACEPTADO y no convertido puede convertirse', () => {
    expect(() => assertConvertible({ estado: 'ACEPTADO', facturaConvertidaId: null })).not.toThrow();
    for (const estado of ['BORRADOR', 'ENVIADO', 'RECHAZADO', 'CADUCADO'] as const) {
      expect(rule(() => assertConvertible({ estado, facturaConvertidaId: null }))).toBe('RB-34');
    }
  });

  it('un presupuesto ya convertido devuelve 409 Conflict', () => {
    expect(() => assertConvertible({ estado: 'ACEPTADO', facturaConvertidaId: 'factura-1' })).toThrow(ConflictError);
  });

  it('operaciones visibles: oculta convertir tras la conversión y aceptar tras la caducidad', () => {
    expect(operacionesPermitidasPresupuesto({ estado: 'ACEPTADO', fechaValidez: bd('2026-12-31'), facturaConvertidaId: null }, TODAY)).toEqual(['convertir']);
    expect(operacionesPermitidasPresupuesto({ estado: 'ACEPTADO', fechaValidez: bd('2026-12-31'), facturaConvertidaId: 'f1' }, TODAY)).toEqual([]);
    expect(operacionesPermitidasPresupuesto({ estado: 'ENVIADO', fechaValidez: bd('2026-12-01'), facturaConvertidaId: null }, TODAY)).toEqual([
      'rechazar',
      'caducar',
    ]);
    for (const estado of ESTADOS_PRESUPUESTO) {
      expect(PRESUPUESTO_OPERACIONES[estado]).toBeDefined();
    }
  });

  it('isCaducadoPorFecha solo marca presupuestos abiertos con validez vencida', () => {
    expect(isCaducadoPorFecha({ estado: 'ENVIADO', fechaValidez: bd('2026-12-10') }, TODAY)).toBe(true);
    expect(isCaducadoPorFecha({ estado: 'BORRADOR', fechaValidez: bd('2026-12-11') }, TODAY)).toBe(false);
    expect(isCaducadoPorFecha({ estado: 'ACEPTADO', fechaValidez: bd('2026-12-01') }, TODAY)).toBe(false);
  });
});
