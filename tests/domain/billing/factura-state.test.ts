import { describe, expect, it } from 'vitest';
import { Factura, type FacturaProps } from '../../../src/domain/billing/factura';
import {
  AnuladaState,
  BorradorState,
  createFacturaState,
  EmitidaState,
  ESTADOS_FACTURA,
  IncobrableState,
  ListaParaEmitirState,
  PagadaState,
  PendienteAprobacionState,
  RectificadaState,
  VencidaState,
  type EmitirFacturaCtx,
  type EstadoFactura,
  type FacturaAccion,
} from '../../../src/domain/billing/factura-state';
import { evaluateEmissionReadiness } from '../../../src/domain/billing/fiscal-snapshot';
import { evaluateClientBillingReadiness, type EstadoCliente, type ReadinessContact } from '../../../src/domain/clients/client-state';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { UnprocessableEntityError } from '../../../src/shared/errors';

const bd = parseBusinessDate;
const TODAY = bd('2026-12-11');
const NOW = '2026-12-11T10:00:00.000Z';

function factura(estado: EstadoFactura, overrides: Partial<FacturaProps> = {}): Factura {
  return new Factura({
    id: 'f1',
    estado,
    estadoEntrega: 'PENDIENTE',
    numeroFactura: ['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'ANULADA'].includes(estado) ? null : 'FAC-2026-000009',
    requiereAprobacion: false,
    fechaEmision: bd('2026-11-01'),
    fechaVencimiento: bd('2026-12-01'),
    importeTotalCents: 121_000,
    saldoPendienteCents: ['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'ANULADA'].includes(estado) ? 0 : 121_000,
    motivoEstado: null,
    aprobacionSolicitadaPorUsuarioId: null,
    ...overrides,
  });
}

const FISCAL = {
  idFiscal: 'B-29000101',
  razonSocial: 'Cliente S.L.',
  direccionFiscal: 'Calle 1',
  codigoPostal: '29001',
  ciudadFiscal: 'Málaga',
  pais: 'ES',
  divisa: 'EUR',
};

const CONTACTO: ReadinessContact = {
  rol: 'FACTURACION',
  vinculoActivo: true,
  personaActiva: true,
  fechaAnonimizacion: null,
  email: 'facturacion@cliente.example',
  telefonoValido: true,
  consentimientoWhatsApp: false,
};

function readinessFor(
  estado: EstadoCliente,
  opts: { fiscal?: typeof FISCAL | null; contactos?: ReadinessContact[]; serie?: boolean; tasa?: boolean; periodo?: boolean; vencimiento?: string } = {},
) {
  const cliente = evaluateClientBillingReadiness({
    estado,
    fiscal: opts.fiscal === undefined ? FISCAL : opts.fiscal,
    contactos: opts.contactos ?? [CONTACTO],
  });
  return evaluateEmissionReadiness({
    cliente: { estado, readiness: cliente },
    lineasCount: 1,
    fechaEmision: TODAY,
    fechaVencimiento: bd(opts.vencimiento ?? '2027-01-10'),
    serieDisponible: opts.serie ?? true,
    tasaDisponible: opts.tasa ?? true,
    periodoAbierto: opts.periodo ?? true,
    divisa: 'EUR',
    monedaBase: 'EUR',
  });
}

function emitCtx(readiness = readinessFor('ACTIVO')): EmitirFacturaCtx {
  return { fechaEmision: TODAY, readiness, emisorUsuarioId: 'u-emisor', now: NOW };
}

function expect422(fn: () => unknown, rule: string): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).details?.['rule']).toBe(rule);
    return error as UnprocessableEntityError;
  }
  throw new Error(`Se esperaba un 422 ${rule}`);
}

describe('FacturaState — matriz de operaciones y propiedades de cada estado', () => {
  const expected: Record<EstadoFactura, { ops: FacturaAccion[]; inmutable: boolean; serie: boolean; editable: boolean }> = {
    BORRADOR: { ops: ['editar', 'eliminar', 'solicitar_aprobacion', 'marcar_lista', 'emitir', 'anular'], inmutable: false, serie: false, editable: true },
    PENDIENTE_APROBACION: { ops: ['aprobar', 'rechazar_aprobacion', 'anular'], inmutable: false, serie: false, editable: false },
    LISTA_PARA_EMITIR: { ops: ['emitir', 'devolver_a_borrador', 'anular'], inmutable: false, serie: false, editable: false },
    EMITIDA: { ops: ['marcar_vencida', 'marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'], inmutable: true, serie: true, editable: false },
    VENCIDA: { ops: ['marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'], inmutable: true, serie: true, editable: false },
    PAGADA: { ops: ['marcar_rectificada', 'revertir_pago'], inmutable: true, serie: true, editable: false },
    ANULADA: { ops: [], inmutable: true, serie: false, editable: false },
    RECTIFICADA: { ops: [], inmutable: true, serie: true, editable: false },
    INCOBRABLE: { ops: [], inmutable: true, serie: true, editable: false },
  };

  it.each(ESTADOS_FACTURA)('%s expone exactamente sus operaciones y flags', (estado) => {
    const f = factura(estado);
    expect(f.estado).toBe(estado);
    expect(f.operacionesPermitidas()).toEqual(expected[estado].ops);
    expect(f.esInmutable()).toBe(expected[estado].inmutable);
    expect(f.consumioSerie()).toBe(expected[estado].serie);
    expect(f.puedeEditar()).toBe(expected[estado].editable);
  });

  it('la factoría crea la clase concreta de cada estado y rechaza estados desconocidos', () => {
    expect(createFacturaState('BORRADOR')).toBeInstanceOf(BorradorState);
    expect(createFacturaState('PENDIENTE_APROBACION')).toBeInstanceOf(PendienteAprobacionState);
    expect(createFacturaState('LISTA_PARA_EMITIR')).toBeInstanceOf(ListaParaEmitirState);
    expect(createFacturaState('EMITIDA')).toBeInstanceOf(EmitidaState);
    expect(createFacturaState('VENCIDA')).toBeInstanceOf(VencidaState);
    expect(createFacturaState('PAGADA')).toBeInstanceOf(PagadaState);
    expect(createFacturaState('ANULADA')).toBeInstanceOf(AnuladaState);
    expect(createFacturaState('RECTIFICADA')).toBeInstanceOf(RectificadaState);
    expect(createFacturaState('INCOBRABLE')).toBeInstanceOf(IncobrableState);
    expect(() => createFacturaState('MIGRADA' as EstadoFactura)).toThrow(RangeError);
  });
});

describe('FacturaState — recorrido completo de transiciones legales', () => {
  it('BORRADOR → PENDIENTE_APROBACION → LISTA_PARA_EMITIR → EMITIDA → VENCIDA → PAGADA → RECTIFICADA', () => {
    const f = factura('BORRADOR', { requiereAprobacion: true });
    const solicitud = f.solicitarAprobacion({ solicitanteId: 'lucia', motivo: 'Descuento pactado con dirección', now: NOW });
    expect(solicitud).toMatchObject({ from: 'BORRADOR', to: 'PENDIENTE_APROBACION', cambios: { aprobacionSolicitadaPorUsuarioId: 'lucia' } });
    expect(f.estado).toBe('PENDIENTE_APROBACION');

    const aprobacion = f.aprobar({ aprobadorId: 'carlos', comentarios: '  Conforme  ', now: NOW });
    expect(aprobacion).toMatchObject({ to: 'LISTA_PARA_EMITIR', cambios: { aprobadoPorUsuarioId: 'carlos', aprobacionComentarios: 'Conforme' } });

    // LISTA_PARA_EMITIR no exige volver a aprobar aunque la factura requiriese aprobación.
    const emision = f.emitir(emitCtx());
    expect(emision).toMatchObject({
      accion: 'emitir',
      from: 'LISTA_PARA_EMITIR',
      to: 'EMITIDA',
      cambios: { fechaEmision: TODAY, emitidaEn: NOW, emitidaPorUsuarioId: 'u-emisor', saldoPendienteCents: 121_000 },
    });
    expect(f.esInmutable()).toBe(true);
    expect(f.consumioSerie()).toBe(true);

    expect(f.marcarVencida({ today: bd('2027-01-20') }).to).toBe('VENCIDA');
    expect(f.marcarPagada({ conciliacionId: 'conc-1', saldoPendienteTrasPagoCents: 0 })).toMatchObject({ to: 'PAGADA', cambios: { saldoPendienteCents: 0 } });
    expect(f.marcarRectificada({ rectificativaId: 'rec-1' }).to).toBe('RECTIFICADA');
    expect(f.operacionesPermitidas()).toEqual([]);
  });

  it('PENDIENTE_APROBACION → rechazar_aprobacion vuelve a BORRADOR con los comentarios del aprobador', () => {
    const f = factura('PENDIENTE_APROBACION', { aprobacionSolicitadaPorUsuarioId: 'lucia' });
    const outcome = f.rechazarAprobacion({ aprobadorId: 'carlos', comentarios: 'Ajuste el descuento al 10 %', now: NOW });
    expect(outcome).toMatchObject({ to: 'BORRADOR', cambios: { aprobacionComentarios: 'Ajuste el descuento al 10 %', aprobadoPorUsuarioId: null } });
    expect(f.estado).toBe('BORRADOR');
    expect422(() => factura('PENDIENTE_APROBACION').rechazarAprobacion({ aprobadorId: 'c', comentarios: 'no', now: NOW }), 'MOTIVO_REQUIRED');
  });

  it('BORRADOR → marcar_lista → devolver_a_borrador (invalida la aprobación previa)', () => {
    const f = factura('BORRADOR');
    expect(f.marcarListaParaEmitir().to).toBe('LISTA_PARA_EMITIR');
    expect(f.devolverABorrador({ motivo: 'Falta una línea' })).toMatchObject({
      to: 'BORRADOR',
      cambios: { aprobadoPorUsuarioId: null, motivoEstado: 'Falta una línea' },
    });
  });

  it('BORRADOR sin aprobación requerida emite directamente', () => {
    expect(factura('BORRADOR').emitir(emitCtx()).to).toBe('EMITIDA');
  });

  it.each(['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR'] as const)('%s → anular exige motivo y no consume serie', (estado) => {
    const f = factura(estado);
    expect422(() => f.anular({ motivo: 'no' }), 'MOTIVO_REQUIRED');
    expect(f.estado).toBe(estado);
    expect(f.anular({ motivo: 'Pedido cancelado por el cliente' })).toMatchObject({ to: 'ANULADA', cambios: { motivoEstado: 'Pedido cancelado por el cliente' } });
    expect(f.consumioSerie()).toBe(false);
    expect(f.esInmutable()).toBe(true);
  });

  it('EMITIDA/VENCIDA → INCOBRABLE con expediente aprobado; EMITIDA → RECTIFICADA', () => {
    expect(factura('EMITIDA').marcarIncobrable({ expedienteIncobrableId: 'exp-1', expedienteAprobado: true }).to).toBe('INCOBRABLE');
    expect(factura('VENCIDA').marcarIncobrable({ expedienteIncobrableId: 'exp-2', expedienteAprobado: true }).to).toBe('INCOBRABLE');
    expect(factura('EMITIDA').marcarRectificada({ rectificativaId: 'rec-1' }).to).toBe('RECTIFICADA');
    expect(factura('VENCIDA').marcarRectificada({ rectificativaId: 'rec-2' }).to).toBe('RECTIFICADA');
  });
});

describe('FacturaState — bloqueos y casos límite críticos', () => {
  it('BORRADOR con requiereAprobacion rechaza emitir() y marcarListaParaEmitir() con 422 APPROVAL_REQUIRED', () => {
    const f = factura('BORRADOR', { requiereAprobacion: true });
    expect(f.operacionesPermitidas()).toEqual(['editar', 'eliminar', 'solicitar_aprobacion', 'anular']);
    expect422(() => f.emitir(emitCtx()), 'APPROVAL_REQUIRED');
    expect422(() => f.marcarListaParaEmitir(), 'APPROVAL_REQUIRED');
    expect(f.estado).toBe('BORRADOR');
  });

  it.each([
    ['PENDIENTE_VALIDACION', 'CLIENTE_NO_ACTIVO'],
    ['BLOQUEADO', 'CLIENTE_NO_ACTIVO'],
    ['INACTIVO', 'CLIENTE_NO_ACTIVO'],
  ] as const)('BORRADOR → EMITIDA rechazado con cliente %s (FR-31)', (estadoCliente, codigo) => {
    const f = factura('BORRADOR');
    const error = expect422(() => f.emitir(emitCtx(readinessFor(estadoCliente))), 'EMISSION_BLOCKED');
    expect(error.details?.['bloqueos']).toContain(codigo);
    expect(f.estado).toBe('BORRADOR');
  });

  it('BORRADOR → EMITIDA rechazado con datos fiscales incompletos o sin contacto de facturación activo (RB-04)', () => {
    const sinFiscal = expect422(() => factura('BORRADOR').emitir(emitCtx(readinessFor('ACTIVO', { fiscal: null }))), 'EMISSION_BLOCKED');
    expect(sinFiscal.details?.['bloqueos']).toContain('DATOS_FISCALES_INCOMPLETOS');
    const sinContacto = expect422(
      () => factura('BORRADOR').emitir(emitCtx(readinessFor('ACTIVO', { contactos: [{ ...CONTACTO, vinculoActivo: false }] }))),
      'EMISSION_BLOCKED',
    );
    expect(sinContacto.details?.['bloqueos']).toContain('SIN_CONTACTO_FACTURACION');
  });

  it('bloqueos de serie, tasa, periodo y vencimiento anterior a la emisión; las advertencias no bloquean (FR-32)', () => {
    const r = readinessFor('ACTIVO', { serie: false, tasa: false, periodo: false, vencimiento: '2026-12-10' });
    expect(r.puedeEmitir).toBe(false);
    expect(r.bloqueos.map((b) => b.codigo)).toEqual(['VENCIMIENTO_ANTERIOR_EMISION', 'SIN_SERIE_ACTIVA', 'TASA_CAMBIO_AUSENTE', 'PERIODO_CERRADO']);

    const sinEmail = readinessFor('ACTIVO', { contactos: [{ ...CONTACTO, email: 'sin-correo' }] });
    expect(sinEmail.puedeEmitir).toBe(true);
    expect(sinEmail.advertencias.map((a) => a.codigo)).toEqual(['SIN_EMAIL_UTILIZABLE']);
    expect(factura('BORRADOR').emitir(emitCtx(sinEmail)).to).toBe('EMITIDA');
  });

  it('EMITIDA rechaza editar, eliminar, anular y devolver a borrador con 422 (RB-14 / RB-15)', () => {
    const f = factura('EMITIDA');
    expect422(() => f.editar(), 'RB-15');
    expect422(() => f.eliminar(), 'RB-14');
    expect422(() => f.anular({ motivo: 'Intento de anulación directa' }), 'RB-15');
    expect422(() => f.devolverABorrador({ motivo: null }), 'RB-15');
    expect422(() => f.emitir(emitCtx()), 'INVOICE_STATE_TRANSITION');
    expect(f.estado).toBe('EMITIDA');
  });

  it('EMITIDA → VENCIDA solo si el vencimiento es anterior a hoy y queda saldo pendiente', () => {
    const f = factura('EMITIDA', { fechaVencimiento: bd('2026-12-11') });
    expect422(() => f.marcarVencida({ today: bd('2026-12-11') }), 'NOT_OVERDUE');
    expect422(() => f.marcarVencida({ today: bd('2026-12-01') }), 'NOT_OVERDUE');
    expect(f.estaVencidaEn(bd('2026-12-11'))).toBe(false);
    expect(f.estaVencidaEn(bd('2026-12-12'))).toBe(true);
    expect422(() => factura('EMITIDA', { saldoPendienteCents: 0 }).marcarVencida({ today: bd('2027-06-01') }), 'NO_PENDING_BALANCE');
    expect(f.marcarVencida({ today: bd('2026-12-12') }).to).toBe('VENCIDA');
  });

  it.each(['EMITIDA', 'VENCIDA'] as const)('%s → PAGADA rechazado sin conciliación o con saldo restante (RB-22 / RB-24)', (estado) => {
    expect422(() => factura(estado).marcarPagada({ conciliacionId: null, saldoPendienteTrasPagoCents: 0 }), 'RB-22');
    expect422(() => factura(estado).marcarPagada({ conciliacionId: 'conc-1', saldoPendienteTrasPagoCents: 100 }), 'RB-24');
  });

  it.each(['EMITIDA', 'VENCIDA'] as const)('%s → INCOBRABLE rechazado sin expediente aprobado (RB-22 / Q-07)', (estado) => {
    expect422(() => factura(estado).marcarIncobrable({ expedienteIncobrableId: null, expedienteAprobado: true }), 'RB-22');
    expect422(() => factura(estado).marcarIncobrable({ expedienteIncobrableId: 'exp-1', expedienteAprobado: false }), 'RB-22');
    expect422(() => factura(estado).marcarRectificada({ rectificativaId: null }), 'RB-15');
  });

  it.each(['ANULADA', 'RECTIFICADA', 'INCOBRABLE'] as const)('el estado terminal %s rechaza cualquier transición posterior', (estado) => {
    const f = factura(estado);
    const intentos: Array<() => unknown> = [
      () => f.editar(),
      () => f.eliminar(),
      () => f.solicitarAprobacion({ solicitanteId: 'u', motivo: 'Motivo válido', now: NOW }),
      () => f.aprobar({ aprobadorId: 'u', now: NOW }),
      () => f.rechazarAprobacion({ aprobadorId: 'u', comentarios: 'Comentario válido', now: NOW }),
      () => f.marcarListaParaEmitir(),
      () => f.devolverABorrador({}),
      () => f.emitir(emitCtx()),
      () => f.anular({ motivo: 'Motivo válido' }),
      () => f.marcarVencida({ today: bd('2030-01-01') }),
      () => f.marcarPagada({ conciliacionId: 'c', saldoPendienteTrasPagoCents: 0 }),
      () => f.marcarRectificada({ rectificativaId: 'r' }),
      () => f.marcarIncobrable({ expedienteIncobrableId: 'e', expedienteAprobado: true }),
    ];
    for (const intento of intentos) {
      expect(intento).toThrow(UnprocessableEntityError);
    }
    expect(f.estado).toBe(estado);
  });

  it('PAGADA admite rectificación y reversión de pago; nunca se confunde con INCOBRABLE', () => {
    const f = factura('PAGADA', { saldoPendienteCents: 0 });
    expect(() => f.marcarIncobrable({ expedienteIncobrableId: 'e', expedienteAprobado: true })).toThrow(UnprocessableEntityError);
    expect(() => f.marcarVencida({ today: bd('2030-01-01') })).toThrow(UnprocessableEntityError);
    expect(f.marcarRectificada({ rectificativaId: 'rec' }).to).toBe('RECTIFICADA');
  });

  it('PagadaState.revertirPago devuelve EMITIDA si no venció, VENCIDA si venció, y valida motivo y saldo (NFR-39)', () => {
    const vigente = factura('PAGADA', { fechaVencimiento: bd('2026-12-20'), saldoPendienteCents: 0, importeTotalCents: 121_000 });
    const outEmitida = vigente.revertirPago({
      conciliacionId: 'conc-1',
      motivo: 'Imputación errónea detectada en auditoría',
      nuevoSaldoPendienteCents: 121_000,
      today: bd('2026-12-11'),
    });
    expect(outEmitida).toMatchObject({
      accion: 'revertir_pago',
      from: 'PAGADA',
      to: 'EMITIDA',
      cambios: { estado: 'EMITIDA', saldoPendienteCents: 121_000, motivoEstado: null },
    });
    expect(vigente.estado).toBe('EMITIDA');
    expect(vigente.saldoPendienteCents).toBe(121_000);

    const vencida = factura('PAGADA', { fechaVencimiento: bd('2026-12-01'), saldoPendienteCents: 0, importeTotalCents: 121_000 });
    const outVencida = vencida.revertirPago({
      conciliacionId: 'conc-2',
      motivo: 'Devolución bancaria SEPA confirmada',
      nuevoSaldoPendienteCents: 50_000,
      today: bd('2026-12-11'),
    });
    expect(outVencida.to).toBe('VENCIDA');
    expect(vencida.estado).toBe('VENCIDA');
    expect(vencida.saldoPendienteCents).toBe(50_000);

    expect422(
      () =>
        factura('PAGADA', { saldoPendienteCents: 0 }).revertirPago({
          conciliacionId: 'conc-3',
          motivo: 'no',
          nuevoSaldoPendienteCents: 1000,
          today: TODAY,
        }),
      'MOTIVO_REQUIRED',
    );
    expect422(
      () =>
        factura('PAGADA', { saldoPendienteCents: 0 }).revertirPago({
          conciliacionId: 'conc-3',
          motivo: 'Motivo válido suficiente',
          nuevoSaldoPendienteCents: 0,
          today: TODAY,
        }),
      'INVALID_REVERTED_BALANCE',
    );
    expect422(
      () =>
        factura('PAGADA', { saldoPendienteCents: 0, importeTotalCents: 1000 }).revertirPago({
          conciliacionId: 'conc-3',
          motivo: 'Motivo válido suficiente',
          nuevoSaldoPendienteCents: 1001,
          today: TODAY,
        }),
      'INVALID_REVERTED_BALANCE',
    );

    for (const st of ['BORRADOR', 'EMITIDA', 'VENCIDA', 'INCOBRABLE', 'ANULADA', 'RECTIFICADA'] as const) {
      expect(() =>
        factura(st).revertirPago({
          conciliacionId: 'conc-x',
          motivo: 'Motivo válido suficiente',
          nuevoSaldoPendienteCents: 1000,
          today: TODAY,
        }),
      ).toThrow(UnprocessableEntityError);
    }
  });

  it('simularEmision refleja las guardas del State sin modificar la entidad', () => {
    const conAprobacion = factura('BORRADOR', { requiereAprobacion: true });
    expect(conAprobacion.simularEmision(emitCtx())).toMatchObject({ ok: false, codigo: 'APROBACION_REQUERIDA' });
    expect(conAprobacion.estado).toBe('BORRADOR');
    expect(factura('PENDIENTE_APROBACION').simularEmision(emitCtx())).toMatchObject({ ok: false, codigo: 'ESTADO_NO_EMITIBLE' });
    const lista = factura('LISTA_PARA_EMITIR');
    expect(lista.simularEmision(emitCtx(readinessFor('BLOQUEADO')))).toEqual({ ok: true });
    expect(lista.estado).toBe('LISTA_PARA_EMITIR');

    // LISTA_PARA_EMITIR sin aprobación de Administrador bloquea emitir si requiereAprobacion pasó a true (p. ej. cambio de tasa).
    const listaSinAprobar = factura('LISTA_PARA_EMITIR', { requiereAprobacion: true, aprobadoPorUsuarioId: null });
    expect(listaSinAprobar.operacionesPermitidas()).toEqual(['devolver_a_borrador', 'anular']);
    expect422(() => listaSinAprobar.emitir(emitCtx()), 'APPROVAL_REQUIRED');
    expect(listaSinAprobar.simularEmision(emitCtx())).toMatchObject({ ok: false, codigo: 'APROBACION_REQUERIDA' });

    const listaAprobada = factura('LISTA_PARA_EMITIR', { requiereAprobacion: true, aprobadoPorUsuarioId: 'carlos' });
    expect(listaAprobada.operacionesPermitidas()).toEqual(['emitir', 'devolver_a_borrador', 'anular']);
    expect(listaAprobada.emitir(emitCtx()).to).toBe('EMITIDA');
  });
});

describe('Factura — estado de entrega separado del estado contable (FR-50)', () => {
  it('recalcularEstadoEntrega nunca altera el estado de la factura', () => {
    const f = factura('EMITIDA');
    expect(f.recalcularEstadoEntrega()).toBe('PENDIENTE');
    expect(f.recalcularEstadoEntrega(['PENDIENTE', 'PENDIENTE'])).toBe('PENDIENTE');
    expect(f.recalcularEstadoEntrega(['ENTREGADO', 'ENTREGADO'])).toBe('ENTREGADA');
    expect(f.recalcularEstadoEntrega(['ENTREGADO', 'FALLIDO'])).toBe('PARCIAL');
    expect(f.recalcularEstadoEntrega(['FALLIDO', 'FALLIDO'])).toBe('FALLIDA');
    expect(f.estadoEntrega).toBe('FALLIDA');
    expect(f.estado).toBe('EMITIDA');
  });
});
