import { describe, expect, it } from 'vitest';
import {
  AlertaRuleStrategyRegistry,
  DesviacionPorcentualStrategy,
  FalloOperativoStrategy,
  VencimientoProximoStrategy,
  type AlertRuleConfig,
  type InvoiceDeviationSample,
  type OperationalFailureSample,
  type UpcomingDueInvoiceSample,
} from '../../src/domain/operations/alert-strategy';
import {
  assertActorCanApprove,
  assertValidApprovalTransition,
  evaluateApprovalEligibility,
  isDeputyActiveOnDate,
  isForbiddenSelfApproval,
} from '../../src/domain/operations/approval-rules';
import {
  canViewComment,
  extractMentionEmails,
  filterMentionRecipients,
  type MentionCandidateUser,
} from '../../src/domain/operations/comment-rules';
import {
  assertValidNotificationPreferences,
  assertValidNotificationTransition,
  isNotificationCompleted,
  notificationRequiresAction,
  resolveNotificationDelivery,
} from '../../src/domain/operations/notification-rules';
import { parseBusinessDate } from '../../src/shared/datetime';
import { ForbiddenError, UnprocessableEntityError } from '../../src/shared/errors';

describe('SLICE-10 — Reglas de dominio de Aprobaciones y Suplentes (RB-07, FR-34)', () => {
  const today = parseBusinessDate('2026-12-11');

  it('RB-07: bloquea autoaprobación si importe > umbral y la permite en el límite exacto', () => {
    expect(isForbiddenSelfApproval('u-admin', 'u-admin', 50_001, 50_000)).toBe(true);
    expect(isForbiddenSelfApproval('u-admin', 'u-admin', 50_000, 50_000)).toBe(false);
    expect(isForbiddenSelfApproval('u-super', 'u-admin', 500_000, 50_000)).toBe(false);

    expect(() =>
      assertActorCanApprove({
        actorId: 'u-admin',
        actorRol: 'ADMINISTRADOR',
        solicitanteUsuarioId: 'u-admin',
        aprobadorAsignadoUsuarioId: 'u-admin',
        estado: 'PENDIENTE',
        importeMonedaBaseCents: 50_001,
        umbralAutoaprobacionCents: 50_000,
        activeDeputies: [],
        today,
      }),
    ).toThrow(ForbiddenError);

    const exact = evaluateApprovalEligibility({
      actorId: 'u-admin',
      actorRol: 'ADMINISTRADOR',
      solicitanteUsuarioId: 'u-admin',
      aprobadorAsignadoUsuarioId: 'u-admin',
      estado: 'PENDIENTE',
      importeMonedaBaseCents: 50_000,
      umbralAutoaprobacionCents: 50_000,
      activeDeputies: [],
      today,
    });
    expect(exact.canResolve).toBe(true);
    expect(exact.blockedBySelfApproval).toBe(false);
  });

  it('FR-34: autoriza suplente vigente y rechaza suplente expirado o revocado', () => {
    const activeDeputy = {
      titularUsuarioId: 'u-titular',
      suplenteUsuarioId: 'u-suplente',
      fechaInicio: parseBusinessDate('2026-12-01'),
      fechaFin: parseBusinessDate('2026-12-31'),
      activa: true,
    };
    const expiredDeputy = {
      ...activeDeputy,
      fechaFin: parseBusinessDate('2026-12-10'),
    };
    const revokedDeputy = {
      ...activeDeputy,
      activa: false,
    };

    expect(isDeputyActiveOnDate(activeDeputy, today)).toBe(true);
    expect(isDeputyActiveOnDate(expiredDeputy, today)).toBe(false);
    expect(isDeputyActiveOnDate(revokedDeputy, today)).toBe(false);

    const ok = evaluateApprovalEligibility({
      actorId: 'u-suplente',
      actorRol: 'ADMINISTRADOR',
      solicitanteUsuarioId: 'u-lector',
      aprobadorAsignadoUsuarioId: 'u-titular',
      estado: 'PENDIENTE',
      importeMonedaBaseCents: 100_000,
      umbralAutoaprobacionCents: 50_000,
      activeDeputies: [activeDeputy],
      today,
    });
    expect(ok.canResolve).toBe(true);
    expect(ok.resolvedViaDeputy).toBe(true);

    const expired = evaluateApprovalEligibility({
      actorId: 'u-suplente',
      actorRol: 'ADMINISTRADOR',
      solicitanteUsuarioId: 'u-lector',
      aprobadorAsignadoUsuarioId: 'u-titular',
      estado: 'PENDIENTE',
      importeMonedaBaseCents: 100_000,
      umbralAutoaprobacionCents: 50_000,
      activeDeputies: [expiredDeputy, revokedDeputy],
      today,
    });
    expect(expired.canResolve).toBe(false);
    expect(expired.resolvedViaDeputy).toBe(false);
  });

  it('rechaza transiciones ilegales de EstadoSolicitud', () => {
    expect(() => assertValidApprovalTransition('PENDIENTE', 'APROBADA')).not.toThrow();
    expect(() => assertValidApprovalTransition('PENDIENTE', 'RECHAZADA')).not.toThrow();
    expect(() => assertValidApprovalTransition('APROBADA', 'RECHAZADA')).toThrow(UnprocessableEntityError);
    expect(() => assertValidApprovalTransition('RECHAZADA', 'APROBADA')).toThrow(UnprocessableEntityError);
    expect(() => assertValidApprovalTransition('CANCELADA', 'APROBADA')).toThrow(UnprocessableEntityError);
  });
});

describe('SLICE-10 — Estrategias deterministas de ReglaAlertaCorporativa (Strategy, A-13, NFR-19)', () => {
  const today = parseBusinessDate('2026-12-11');

  const baseDeviationRule = (umbralValor: number): AlertRuleConfig => ({
    id: 'rule-dev',
    codigo: 'ALERT_DEV',
    nombre: 'Desviación',
    tipoCondicion: 'DESVIACION_PORCENTUAL',
    umbralValor,
    parametros: { ventanaMeses: 6, minFacturasHistoricas: 2 },
    prioridad: 'ALTA',
    canalDefecto: 'TIEMPO_REAL',
    destinatarioTipo: 'AMBOS',
  });

  const makeInv = (overrides: Partial<InvoiceDeviationSample>): InvoiceDeviationSample => ({
    id: 'inv-1',
    numeroFactura: 'FAC-2026-000001',
    clienteId: 'cli-1',
    clienteNombre: 'Cliente Demo',
    responsableUsuarioId: 'u-lector',
    tipo: 'PUNTUAL',
    estado: 'EMITIDA',
    fechaEmision: parseBusinessDate('2026-11-10'),
    importeMonedaBaseCents: 100_000,
    monedaBase: 'EUR',
    ...overrides,
  });

  it('DesviacionPorcentualStrategy: dispara exactamente en umbral 3000 bps y NO en 3001 bps; detecta desviación negativa; respeta mínimo histórico y excluye MIGRADA', () => {
    const strategy = new DesviacionPorcentualStrategy();
    const history: InvoiceDeviationSample[] = [
      makeInv({ id: 'h-1', numeroFactura: 'FAC-1', fechaEmision: parseBusinessDate('2026-09-10'), importeMonedaBaseCents: 100_000, estado: 'PAGADA' }),
      makeInv({ id: 'h-2', numeroFactura: 'FAC-2', fechaEmision: parseBusinessDate('2026-10-10'), importeMonedaBaseCents: 100_000, estado: 'PAGADA' }),
      makeInv({ id: 'cand-pos', numeroFactura: 'FAC-3', fechaEmision: parseBusinessDate('2026-12-10'), importeMonedaBaseCents: 130_000, estado: 'EMITIDA' }),
    ];

    const matchesAt3000 = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: history,
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    expect(matchesAt3000).toHaveLength(1);
    expect(matchesAt3000[0]?.entidadId).toBe('cand-pos');
    expect(matchesAt3000[0]?.metricas['desviacionBps']).toBe(3000);

    const matchesAt3001 = strategy.evaluate({
      regla: baseDeviationRule(3001),
      today,
      facturasRecientes: history,
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    expect(matchesAt3001).toHaveLength(0);

    // Desviación negativa: media 100_000, nueva factura 65_000 → 3500 bps → dispara
    const negativeMatches = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: [
        makeInv({ id: 'h-1', estado: 'PAGADA', importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'h-2', estado: 'PAGADA', importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'cand-neg', estado: 'EMITIDA', importeMonedaBaseCents: 65_000 }),
      ],
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    expect(negativeMatches).toHaveLength(1);
    expect(negativeMatches[0]?.entidadId).toBe('cand-neg');
    expect(negativeMatches[0]?.metricas['desviacionBps']).toBe(3500);

    // Menos facturas históricas que minFacturasHistoricas (solo 1) → no dispara
    const insufficientHistory = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: [
        makeInv({ id: 'h-1', estado: 'PAGADA', importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'cand', estado: 'EMITIDA', importeMonedaBaseCents: 200_000 }),
      ],
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    expect(insufficientHistory).toHaveLength(0);

    // Facturas MIGRADA excluidas del cálculo
    const withMigrated = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: [
        makeInv({ id: 'h-1', estado: 'PAGADA', importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'h-mig', tipo: 'MIGRADA', estado: 'MIGRADA', importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'cand', estado: 'EMITIDA', importeMonedaBaseCents: 200_000 }),
      ],
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    expect(withMigrated).toHaveLength(0);
  });

  it('DesviacionPorcentualStrategy: el histórico excluye facturas no emitidas, sin fecha de emisión o posteriores a la factura evaluada', () => {
    const strategy = new DesviacionPorcentualStrategy();
    const matches = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: [
        makeInv({ id: 'h-1', estado: 'PAGADA', fechaEmision: parseBusinessDate('2026-10-01'), importeMonedaBaseCents: 100_000 }),
        // Pendiente de aprobación sin fecha de emisión: no es histórico.
        makeInv({ id: 'h-pend', estado: 'PENDIENTE_APROBACION', fechaEmision: null, importeMonedaBaseCents: 100_000 }),
        // Lista para emitir con fecha prevista: no emitida, no es histórico.
        makeInv({ id: 'h-lista', estado: 'LISTA_PARA_EMITIR', fechaEmision: parseBusinessDate('2026-10-05'), importeMonedaBaseCents: 100_000 }),
        // Emitida después de la candidata: no puede formar parte de su histórico.
        makeInv({ id: 'h-futura', estado: 'PAGADA', fechaEmision: parseBusinessDate('2026-11-20'), importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'cand', estado: 'EMITIDA', fechaEmision: parseBusinessDate('2026-11-01'), importeMonedaBaseCents: 200_000 }),
      ],
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    // Solo 1 factura histórica válida para `cand` (< minFacturasHistoricas = 2) → no dispara para ella.
    expect(matches.some((m) => m.entidadId === 'cand')).toBe(false);

    // Con un segundo histórico válido anterior a la candidata sí dispara (media 100_000 → +10000 bps).
    const withValidHistory = strategy.evaluate({
      regla: baseDeviationRule(3000),
      today,
      facturasRecientes: [
        makeInv({ id: 'h-1', estado: 'PAGADA', fechaEmision: parseBusinessDate('2026-10-01'), importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'h-2', estado: 'VENCIDA', fechaEmision: parseBusinessDate('2026-10-15'), importeMonedaBaseCents: 100_000 }),
        makeInv({ id: 'h-futura', estado: 'PAGADA', fechaEmision: parseBusinessDate('2026-11-20'), importeMonedaBaseCents: 900_000 }),
        makeInv({ id: 'cand', estado: 'EMITIDA', fechaEmision: parseBusinessDate('2026-11-01'), importeMonedaBaseCents: 200_000 }),
      ],
      facturasProximasVencer: [],
      fallosOperativos: [],
    });
    const cand = withValidHistory.find((m) => m.entidadId === 'cand');
    expect(cand?.metricas['mediaHistoricaCents']).toBe(100_000);
    expect(cand?.metricas['facturasHistoricasCount']).toBe(2);
    expect(cand?.metricas['desviacionBps']).toBe(10_000);
  });

  it('VencimientoProximoStrategy: dispara en 0 y 5 días exactos; NO dispara en 6 días ni ya vencidas (-1 día)', () => {
    const strategy = new VencimientoProximoStrategy();
    const rule: AlertRuleConfig = {
      id: 'rule-due',
      codigo: 'ALERT_DUE_5D',
      nombre: 'Vencimiento 5d',
      tipoCondicion: 'VENCIMIENTO_PROXIMO',
      umbralValor: 5,
      parametros: { incluirVencidas: false },
      prioridad: 'MEDIA',
      canalDefecto: 'TIEMPO_REAL',
      destinatarioTipo: 'RESPONSABLE_CARTERA',
    };

    const samples: UpcomingDueInvoiceSample[] = [
      { id: 'd-0', numeroFactura: 'FAC-0', clienteId: 'c1', clienteNombre: 'C1', responsableUsuarioId: 'u1', estado: 'EMITIDA', fechaVencimiento: parseBusinessDate('2026-12-11'), saldoPendienteCents: 10_000, divisa: 'EUR' },
      { id: 'd-5', numeroFactura: 'FAC-5', clienteId: 'c1', clienteNombre: 'C1', responsableUsuarioId: 'u1', estado: 'EMITIDA', fechaVencimiento: parseBusinessDate('2026-12-16'), saldoPendienteCents: 10_000, divisa: 'EUR' },
      { id: 'd-6', numeroFactura: 'FAC-6', clienteId: 'c1', clienteNombre: 'C1', responsableUsuarioId: 'u1', estado: 'EMITIDA', fechaVencimiento: parseBusinessDate('2026-12-17'), saldoPendienteCents: 10_000, divisa: 'EUR' },
      { id: 'd-neg', numeroFactura: 'FAC-N', clienteId: 'c1', clienteNombre: 'C1', responsableUsuarioId: 'u1', estado: 'EMITIDA', fechaVencimiento: parseBusinessDate('2026-12-10'), saldoPendienteCents: 10_000, divisa: 'EUR' },
    ];

    const matches = strategy.evaluate({
      regla: rule,
      today,
      facturasRecientes: [],
      facturasProximasVencer: samples,
      fallosOperativos: [],
    });
    expect(matches.map((m) => m.entidadId)).toEqual(['d-0', 'd-5']);
  });

  it('FalloOperativoStrategy: dispara solo cuando los fallos elegibles alcanzan umbralValor', () => {
    const strategy = new FalloOperativoStrategy();
    const rule = (umbralValor: number): AlertRuleConfig => ({
      id: 'rule-fail',
      codigo: 'ALERT_FAIL',
      nombre: 'Fallos',
      tipoCondicion: 'FALLO_OPERATIVO',
      umbralValor,
      parametros: { origenes: ['REBOTE_EMAIL', 'BATCH_ERROR'] },
      prioridad: 'ALTA',
      canalDefecto: 'TIEMPO_REAL',
      destinatarioTipo: 'BANDEJA_ADMINISTRACION',
    });

    const failures: OperationalFailureSample[] = [
      { entidadTipo: 'INCIDENCIA', entidadId: 'inc-1', origen: 'REBOTE_EMAIL', clienteId: 'c1', clienteNombre: 'C1', responsableUsuarioId: 'u1', titulo: 'Rebote', detalle: 'Rebote email', enlaceRuta: '/facturacion/f1' },
      { entidadTipo: 'TAREA_BATCH', entidadId: 'bt-1', origen: 'BATCH_ERROR', clienteId: null, clienteNombre: null, responsableUsuarioId: null, titulo: 'Error batch', detalle: 'Fallo batch', enlaceRuta: '/automatizacion/bt-1' },
    ];

    expect(
      strategy.evaluate({ regla: rule(3), today, facturasRecientes: [], facturasProximasVencer: [], fallosOperativos: failures }),
    ).toHaveLength(0);
    expect(
      strategy.evaluate({ regla: rule(2), today, facturasRecientes: [], facturasProximasVencer: [], fallosOperativos: failures }),
    ).toHaveLength(2);

    const registry = new AlertaRuleStrategyRegistry();
    expect(registry.listTypes().sort()).toEqual(['DESVIACION_PORCENTUAL', 'FALLO_OPERATIVO', 'VENCIMIENTO_PROXIMO']);
  });
});

describe('SLICE-10 — Reglas de Notificaciones Internas y Preferencias (RB-25, NFR-40)', () => {
  it('RB-25: INFORMATIVA se completa al marcar LEIDA; ALERTA e INCIDENCIA siguen requiriendo acción hasta ATENDIDA o RESUELTA', () => {
    expect(isNotificationCompleted('INFORMATIVA', 'LEIDA')).toBe(true);
    expect(notificationRequiresAction('INFORMATIVA', 'LEIDA')).toBe(false);

    expect(isNotificationCompleted('ALERTA', 'LEIDA')).toBe(false);
    expect(notificationRequiresAction('ALERTA', 'LEIDA')).toBe(true);
    expect(notificationRequiresAction('ALERTA', 'ATENDIDA')).toBe(false);
    expect(notificationRequiresAction('INCIDENCIA', 'LEIDA')).toBe(true);
    expect(notificationRequiresAction('INCIDENCIA', 'RESUELTA')).toBe(false);

    expect(() => assertValidNotificationTransition('ALERTA', 'RESUELTA', 'LEIDA')).toThrow(UnprocessableEntityError);
    expect(() => assertValidNotificationTransition('ALERTA', 'ATENDIDA', 'LEIDA')).toThrow(UnprocessableEntityError);
    expect(() => assertValidNotificationTransition('INFORMATIVA', 'PENDIENTE', 'ATENDIDA')).toThrow(UnprocessableEntityError);
  });

  it('NFR-40: rechaza silenciar ALERTA o INCIDENCIA y respeta preferencia de canal TIEMPO_REAL vs RESUMEN_DIARIO', () => {
    expect(() =>
      assertValidNotificationPreferences([
        { tipoNotificacion: 'ALERTA', canal: 'RESUMEN_DIARIO', silenciada: true },
      ]),
    ).toThrow(UnprocessableEntityError);

    expect(() =>
      assertValidNotificationPreferences([
        { tipoNotificacion: 'INCIDENCIA', canal: 'TIEMPO_REAL', silenciada: true },
      ]),
    ).toThrow(UnprocessableEntityError);

    expect(() =>
      assertValidNotificationPreferences([
        { tipoNotificacion: 'INFORMATIVA', canal: 'RESUMEN_DIARIO', silenciada: true },
      ]),
    ).not.toThrow();

    expect(
      resolveNotificationDelivery({
        tipo: 'INFORMATIVA',
        defaultCanal: 'TIEMPO_REAL',
        preference: { tipoNotificacion: 'INFORMATIVA', canal: 'RESUMEN_DIARIO', silenciada: true },
      }),
    ).toEqual({ deliver: false, canal: 'RESUMEN_DIARIO' });

    expect(
      resolveNotificationDelivery({
        tipo: 'ALERTA',
        defaultCanal: 'TIEMPO_REAL',
        preference: { tipoNotificacion: 'ALERTA', canal: 'RESUMEN_DIARIO', silenciada: false },
      }),
    ).toEqual({ deliver: true, canal: 'RESUMEN_DIARIO' });
  });
});

describe('SLICE-10 — Comentarios Internos y @menciones (FR-39, FR-84)', () => {
  it('extrae y deduplica @menciones @turbineh.com ignorando dominios externos', () => {
    const emails = extractMentionEmails(
      'Hola @Admin@turbineh.com, revisar con @superadmin@turbineh.com y @admin@turbineh.com (no @externo@gmail.com).',
    );
    expect(emails).toEqual(['admin@turbineh.com', 'superadmin@turbineh.com']);
  });

  it('FR-39: filtra usuarios LECTOR de menciones en comentarios RESTRINGIDO y valida acceso a cartera en OPERATIVO', () => {
    expect(canViewComment('OPERATIVO', false)).toBe(true);
    expect(canViewComment('RESTRINGIDO', false)).toBe(false);
    expect(canViewComment('RESTRINGIDO', true)).toBe(true);

    const candidates: MentionCandidateUser[] = [
      { usuarioId: 'u-admin', email: 'admin@turbineh.com', nombre: 'Admin', rol: 'ADMINISTRADOR', activo: true, hasClientAccess: true },
      { usuarioId: 'u-lector-ok', email: 'lector@turbineh.com', nombre: 'Lector 1', rol: 'LECTOR', activo: true, hasClientAccess: true },
      { usuarioId: 'u-lector-out', email: 'lector2@turbineh.com', nombre: 'Lector 2', rol: 'LECTOR', activo: true, hasClientAccess: false },
      { usuarioId: 'u-inactive', email: 'old@turbineh.com', nombre: 'Old', rol: 'ADMINISTRADOR', activo: false, hasClientAccess: true },
    ];

    const restrictedRecipients = filterMentionRecipients('RESTRINGIDO', 'u-super', candidates);
    expect(restrictedRecipients.map((r) => r.usuarioId)).toEqual(['u-admin']);

    const operativeRecipients = filterMentionRecipients('OPERATIVO', 'u-super', candidates);
    expect(operativeRecipients.map((r) => r.usuarioId)).toEqual(['u-admin', 'u-lector-ok']);
  });
});
