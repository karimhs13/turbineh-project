import { describe, expect, it } from 'vitest';
import { Suscripcion, assertClientePermiteAltaSuscripcion, type SuscripcionProps } from '../../../src/domain/subscriptions/suscripcion';
import {
  ActivaSuscripcionState,
  CanceladaSuscripcionState,
  createSuscripcionState,
  FinalizadaSuscripcionState,
  PendienteSuscripcionState,
  SuspendidaSuscripcionState,
  type ClienteActivacionInfo,
  type EstadoSuscripcion,
} from '../../../src/domain/subscriptions/suscripcion-state';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { UnprocessableEntityError } from '../../../src/shared/errors';

const bd = parseBusinessDate;
const TODAY = bd('2026-12-11');

const CLIENTE_OK: ClienteActivacionInfo = {
  estado: 'ACTIVO',
  readiness: { puedeFacturarRecurrente: true, fiscalCompleto: true, tieneContactoFacturacionActivo: true, bloqueos: [] },
};
const CLIENTE_PENDIENTE: ClienteActivacionInfo = {
  estado: 'PENDIENTE_VALIDACION',
  readiness: { puedeFacturarRecurrente: false, fiscalCompleto: true, tieneContactoFacturacionActivo: true, bloqueos: ['Facturación recurrente bloqueada'] },
};
const CLIENTE_SIN_FISCAL: ClienteActivacionInfo = {
  estado: 'ACTIVO',
  readiness: { puedeFacturarRecurrente: false, fiscalCompleto: false, tieneContactoFacturacionActivo: true, bloqueos: ['Datos fiscales incompletos'] },
};
const CLIENTE_SIN_CONTACTO: ClienteActivacionInfo = {
  estado: 'ACTIVO',
  readiness: { puedeFacturarRecurrente: false, fiscalCompleto: true, tieneContactoFacturacionActivo: false, bloqueos: ['Falta contacto'] },
};

function sub(estado: EstadoSuscripcion, overrides: Partial<SuscripcionProps> = {}): Suscripcion {
  return new Suscripcion({
    id: 's1',
    estado,
    fechaInicio: bd('2026-11-15'),
    fechaFin: null,
    fechaBajaEfectiva: null,
    fechaPausaInicio: null,
    fechaReactivacionPrevista: null,
    motivoPausa: null,
    avisoReactivacionEmitidoEn: null,
    motivoEstado: null,
    conservaRecobroPendiente: true,
    ...overrides,
  });
}

function err(fn: () => unknown): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    return error as UnprocessableEntityError;
  }
  throw new Error('Se esperaba un 422');
}

const PAUSA = { motivo: 'Parada técnica', fechaPausaInicio: bd('2026-12-01'), fechaReactivacionPrevista: bd('2027-01-01') };
const BAJA = { motivo: 'Baja comercial', fechaBajaEfectiva: bd('2026-12-31') };
const FIN = { motivo: 'Fin de contrato', fechaFin: bd('2026-12-31') };

describe('createSuscripcionState()', () => {
  it('construye la clase concreta de cada estado persistido', () => {
    expect(createSuscripcionState('PENDIENTE')).toBeInstanceOf(PendienteSuscripcionState);
    expect(createSuscripcionState('ACTIVA')).toBeInstanceOf(ActivaSuscripcionState);
    expect(createSuscripcionState('SUSPENDIDA')).toBeInstanceOf(SuspendidaSuscripcionState);
    expect(createSuscripcionState('CANCELADA')).toBeInstanceOf(CanceladaSuscripcionState);
    expect(createSuscripcionState('FINALIZADA')).toBeInstanceOf(FinalizadaSuscripcionState);
  });
});

describe('PENDIENTE → ACTIVA (RB-04, FR-53)', () => {
  it('activa con cliente ACTIVO + RB-04 completo y fechaInicio <= today', () => {
    const s = sub('PENDIENTE');
    const outcome = s.activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: false });
    expect(outcome).toMatchObject({ from: 'PENDIENTE', to: 'ACTIVA', recalcularProrrateo: false });
    expect(s.estado).toBe('ACTIVA');
    expect(s.fechaInicio).toBe('2026-11-15');
  });

  it.each([
    ['cliente PENDIENTE_VALIDACION', CLIENTE_PENDIENTE],
    ['datos fiscales incompletos', CLIENTE_SIN_FISCAL],
    ['sin contacto FACTURACION activo', CLIENTE_SIN_CONTACTO],
  ])('bloqueada con 422 RB-04 si %s (sin mutar la entidad)', (_label, cliente) => {
    const s = sub('PENDIENTE');
    expect(err(() => s.activar({ today: TODAY, cliente, adelantarFechaInicio: false })).details).toMatchObject({ rule: 'RB-04' });
    expect(s.estado).toBe('PENDIENTE');
  });

  it('bloqueada con 422 FR-53 si fechaInicio > today sin adelantar; con adelantar fija fechaInicio = today y recalcula', () => {
    const futura = sub('PENDIENTE', { fechaInicio: bd('2027-01-15') });
    expect(err(() => futura.activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: false })).details).toMatchObject({ rule: 'FR-53' });
    expect(futura.estado).toBe('PENDIENTE');

    const outcome = futura.activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: true });
    expect(outcome.recalcularProrrateo).toBe(true);
    expect(outcome.cambios.fechaInicio).toBe(TODAY);
    expect(futura.estado).toBe('ACTIVA');
    expect(futura.fechaInicio).toBe(TODAY);
  });

  it('PENDIENTE nunca es elegible para facturación recurrente (carencia)', () => {
    const s = sub('PENDIENTE', { fechaInicio: bd('2026-01-01') });
    expect(s.esElegibleParaFacturacionRecurrente(TODAY)).toBe(false);
    expect(sub('PENDIENTE', { fechaInicio: bd('2027-01-15') }).tieneActivacionFutura(TODAY)).toBe(true);
    expect(s.tieneActivacionFutura(TODAY)).toBe(false);
  });
});

describe('ACTIVA', () => {
  it('solo es elegible para facturación si fechaContable >= fechaInicio', () => {
    const s = sub('ACTIVA');
    expect(s.esElegibleParaFacturacionRecurrente(bd('2026-11-14'))).toBe(false);
    expect(s.esElegibleParaFacturacionRecurrente(bd('2026-11-15'))).toBe(true);
    expect(s.esElegibleParaFacturacionRecurrente(TODAY)).toBe(true);
  });

  it('→ SUSPENDIDA exige motivo ≥ 5 y fechaReactivacionPrevista > fechaPausaInicio', () => {
    expect(err(() => sub('ACTIVA').pausar({ ...PAUSA, motivo: 'abc' })).details).toMatchObject({ rule: 'MOTIVO_REQUIRED' });
    expect(err(() => sub('ACTIVA').pausar({ ...PAUSA, fechaReactivacionPrevista: PAUSA.fechaPausaInicio })).details).toMatchObject({ rule: 'FECHAS_PAUSA' });
    expect(err(() => sub('ACTIVA').pausar({ ...PAUSA, fechaReactivacionPrevista: bd('2026-11-30') })).details).toMatchObject({ rule: 'FECHAS_PAUSA' });
    expect(err(() => sub('ACTIVA').pausar({ ...PAUSA, fechaPausaInicio: bd('2026-11-01') })).details).toMatchObject({ rule: 'FECHAS_PAUSA' });

    const s = sub('ACTIVA');
    const outcome = s.pausar(PAUSA);
    expect(outcome.to).toBe('SUSPENDIDA');
    expect(s.snapshot()).toMatchObject({
      estado: 'SUSPENDIDA',
      fechaPausaInicio: '2026-12-01',
      fechaReactivacionPrevista: '2027-01-01',
      motivoPausa: 'Parada técnica',
    });
  });

  it('rechaza activar o reanudar (422) y no permite editar la fecha de inicio', () => {
    expect(err(() => sub('ACTIVA').activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: false })).details).toMatchObject({
      rule: 'SUBSCRIPTION_STATE_TRANSITION',
      accion: 'activar',
    });
    expect(err(() => sub('ACTIVA').reanudar({ today: TODAY, cliente: CLIENTE_OK })).details).toMatchObject({ accion: 'reanudar' });
    expect(err(() => sub('ACTIVA').assertPuedeEditar({ cambiaFechaInicio: true })).details).toMatchObject({ rule: 'FECHA_INICIO_NO_EDITABLE' });
    expect(() => sub('ACTIVA').assertPuedeEditar({ cambiaFechaInicio: false })).not.toThrow();
    expect(() => sub('PENDIENTE').assertPuedeEditar({ cambiaFechaInicio: true })).not.toThrow();
  });
});

describe('SUSPENDIDA: pausa vencida sin reanudación implícita (FR-54)', () => {
  const pausada = () => sub('SUSPENDIDA', { fechaPausaInicio: bd('2026-11-01'), fechaReactivacionPrevista: bd('2026-12-05'), motivoPausa: 'Obras' });

  it('tieneReactivacionPendiente es false antes de la fecha prevista y true en ella o después', () => {
    const s = pausada();
    expect(s.tieneReactivacionPendiente(bd('2026-12-04'))).toBe(false);
    expect(s.tieneReactivacionPendiente(bd('2026-12-05'))).toBe(true);
    expect(s.tieneReactivacionPendiente(TODAY)).toBe(true);
    expect(sub('ACTIVA', { fechaReactivacionPrevista: bd('2026-12-05') }).tieneReactivacionPendiente(TODAY)).toBe(false);
  });

  it('nunca es elegible para facturación recurrente aunque se supere la fecha prevista', () => {
    const s = pausada();
    for (const fecha of ['2026-11-20', '2026-12-05', '2026-12-11', '2027-06-01']) {
      expect(s.esElegibleParaFacturacionRecurrente(bd(fecha))).toBe(false);
    }
    expect(s.estado).toBe('SUSPENDIDA');
  });

  it('→ ACTIVA explícita revalida RB-04 y limpia los datos de pausa', () => {
    const bloqueada = pausada();
    expect(err(() => bloqueada.reanudar({ today: TODAY, cliente: CLIENTE_SIN_CONTACTO })).details).toMatchObject({ rule: 'RB-04' });
    expect(bloqueada.estado).toBe('SUSPENDIDA');

    const s = pausada();
    const outcome = s.reanudar({ today: TODAY, cliente: CLIENTE_OK, motivo: 'Fin de obras' });
    expect(outcome).toMatchObject({ from: 'SUSPENDIDA', to: 'ACTIVA', motivo: 'Fin de obras' });
    expect(s.snapshot()).toMatchObject({
      estado: 'ACTIVA',
      fechaPausaInicio: null,
      fechaReactivacionPrevista: null,
      motivoPausa: null,
      avisoReactivacionEmitidoEn: null,
    });
    expect(s.esElegibleParaFacturacionRecurrente(TODAY)).toBe(true);
  });

  it('rechaza volver a pausar o activar (422)', () => {
    expect(err(() => pausada().pausar(PAUSA)).details).toMatchObject({ accion: 'pausar' });
    expect(err(() => pausada().activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: false })).details).toMatchObject({ accion: 'activar' });
  });
});

describe('Bajas → CANCELADA (FR-12, RB-06, RB-18, Q-02)', () => {
  it.each<EstadoSuscripcion>(['PENDIENTE', 'ACTIVA', 'SUSPENDIDA'])('%s → CANCELADA conserva el recobro pendiente y detiene la facturación', (estado) => {
    const s = sub(estado);
    expect(err(() => sub(estado).cancelar({ ...BAJA, motivo: 'no' })).details).toMatchObject({ rule: 'MOTIVO_REQUIRED' });
    const outcome = s.cancelar(BAJA);
    expect(outcome.to).toBe('CANCELADA');
    expect(s.estado).toBe('CANCELADA');
    expect(s.conservaRecobroPendiente).toBe(true);
    expect(s.snapshot()).toMatchObject({ fechaBajaEfectiva: '2026-12-31', motivoEstado: 'Baja comercial' });
    expect(s.esElegibleParaFacturacionRecurrente(bd('2027-01-01'))).toBe(false);
  });

  it('ACTIVA/SUSPENDIDA rechazan una baja efectiva anterior al inicio', () => {
    expect(err(() => sub('ACTIVA').cancelar({ ...BAJA, fechaBajaEfectiva: bd('2026-11-01') })).details).toMatchObject({ rule: 'FECHA_BAJA' });
  });
});

describe('Finalización y estados terminales', () => {
  it('ACTIVA y SUSPENDIDA → FINALIZADA con motivo y fechaFin >= fechaInicio', () => {
    for (const estado of ['ACTIVA', 'SUSPENDIDA'] as const) {
      const s = sub(estado);
      expect(s.finalizar(FIN).to).toBe('FINALIZADA');
      expect(s.snapshot().fechaFin).toBe('2026-12-31');
    }
    expect(err(() => sub('ACTIVA').finalizar({ ...FIN, fechaFin: bd('2026-01-01') })).details).toMatchObject({ rule: 'FECHA_FIN' });
    expect(err(() => sub('PENDIENTE').finalizar(FIN)).details).toMatchObject({ accion: 'finalizar' });
  });

  it.each<EstadoSuscripcion>(['CANCELADA', 'FINALIZADA'])('%s rechaza todas las transiciones y ediciones con 422', (estado) => {
    const s = sub(estado);
    const attempts: Array<() => unknown> = [
      () => s.activar({ today: TODAY, cliente: CLIENTE_OK, adelantarFechaInicio: true }),
      () => s.pausar(PAUSA),
      () => s.reanudar({ today: TODAY, cliente: CLIENTE_OK }),
      () => s.cancelar(BAJA),
      () => s.finalizar(FIN),
      () => s.assertPuedeEditar({ cambiaFechaInicio: false }),
      () => s.assertPuedeRecibirPropuestaAjuste(),
    ];
    for (const attempt of attempts) {
      expect(err(attempt).statusCode).toBe(422);
    }
    expect(s.estado).toBe(estado);
    expect(s.operacionesPermitidas()).toEqual([]);
    expect(s.esElegibleParaFacturacionRecurrente(TODAY)).toBe(false);
  });

  it('operacionesPermitidas refleja la matriz de cada estado', () => {
    expect(sub('PENDIENTE').operacionesPermitidas()).toEqual(['activar', 'cancelar', 'editar_condiciones', 'proponer_ajuste']);
    expect(sub('ACTIVA').operacionesPermitidas()).toEqual(['pausar', 'cancelar', 'finalizar', 'editar_condiciones', 'proponer_ajuste']);
    expect(sub('SUSPENDIDA').operacionesPermitidas()).toEqual(['reanudar', 'cancelar', 'finalizar', 'editar_condiciones', 'proponer_ajuste']);
  });
});

describe('Alta de suscripción según el estado del cliente (FR-31)', () => {
  it('solo admite clientes ACTIVO o PENDIENTE_VALIDACION', () => {
    expect(() => assertClientePermiteAltaSuscripcion('ACTIVO')).not.toThrow();
    expect(() => assertClientePermiteAltaSuscripcion('PENDIENTE_VALIDACION')).not.toThrow();
    for (const estado of ['INACTIVO', 'BLOQUEADO', 'BAJA_SOLICITADA'] as const) {
      expect(err(() => assertClientePermiteAltaSuscripcion(estado)).details).toMatchObject({ rule: 'FR-31' });
    }
  });
});
