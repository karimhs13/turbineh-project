import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessDayCheckResultSchema,
  CalendarResponseSchema,
  CalendarsListResponseSchema,
  HolidayResponseSchema,
} from '../../src/shared/schemas/calendar';
import {
  CommunicationControlResponseSchema,
  DeliveriesListResponseSchema,
  DeliveryDetailResponseSchema,
  InvoiceDeliveriesResponseSchema,
  RetryDeliveryResponseSchema,
  SendInvoiceDeliveryResponseSchema,
  TestSendTemplateResponseSchema,
} from '../../src/shared/schemas/communications';
import { EmitInvoiceResponseSchema } from '../../src/shared/schemas/invoices';
import {
  TemplatePreviewResponseSchema,
  TemplateResponseSchema,
  TemplatesListResponseSchema,
} from '../../src/shared/schemas/templates';
import { auditByRequest, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitInvoice, getInvoice, lineBody } from './billing-helpers';
import { countRows, createClient, expectError, linkNewContact, newLector, uniqueSuffix } from './client-helpers';
import { runSeed } from './helpers';

let adminCookie: string;
let lectorCookie: string;

beforeAll(async () => {
  await runSeed();
  adminCookie = await loginOk('admin@turbineh.com');
  lectorCookie = await loginOk('lector@turbineh.com');
});

async function createActiveClientWithContacts(
  cookie: string,
  contacts: Array<{ email: string; telefono?: string | null; consentimientoWhatsApp?: boolean; idioma?: string }>,
  assignedUserId?: string,
) {
  const client = await createClient(cookie, assignedUserId ? { asignadoAUsuarioId: assignedUserId } : {});
  const links = [];
  for (const c of contacts) {
    links.push(
      await linkNewContact(cookie, client.id, {
        rol: 'FACTURACION',
        email: c.email,
        telefono: c.telefono === undefined ? '+34600111222' : c.telefono,
        consentimientoWhatsApp: c.consentimientoWhatsApp ?? false,
        idioma: c.idioma ?? 'es',
      }),
    );
  }
  const activated = await call(`/clients/${client.id}/state`, {
    method: 'POST',
    cookie,
    body: { estado: 'ACTIVO', version: client.version, motivo: 'Alta verificada para pruebas SLICE-07' },
  });
  expect(activated.status).toBe(200);
  return { clientId: client.id, links };
}

async function createAndEmitInvoice(
  cookie: string,
  clientId: string,
  extraEmit: Record<string, unknown> = {},
) {
  const draft = await createInvoice(cookie, {
    clienteId: clientId,
    fechaEmisionPrevista: '2026-12-15',
    lineas: [lineBody({ descripcion: 'Servicio técnico SLICE-07', precioUnitarioCents: 100_000 })],
  });
  const res = await emitInvoice(cookie, draft.id, draft.version, {
    key: `emit-${uniqueSuffix()}`,
    fechaEmision: '2026-12-15',
    extra: extraEmit,
  });
  expect(res.status).toBe(200);
  return EmitInvoiceResponseSchema.parse(await res.json());
}

describe('SLICE-07 (1) — Calendario laboral y RBAC (FR-28, RB-03)', () => {
  it('LECTOR puede consultar calendarios y check-business-day, pero recibe 403 al crear calendario o añadir festivo', async () => {
    const listRes = await call('/calendar', { cookie: lectorCookie });
    expect(listRes.status).toBe(200);
    const list = CalendarsListResponseSchema.parse(await listRes.json());
    expect(list.items.some((c) => c.pais === 'ES' && c.anio === 2026)).toBe(true);

    const checkRes = await call('/calendar/check-business-day?fecha=2026-12-25&pais=ES', { cookie: lectorCookie });
    expect(checkRes.status).toBe(200);
    const check = BusinessDayCheckResultSchema.parse(await checkRes.json());
    expect(check.esDiaHabil).toBe(false);
    expect(check.siguienteDiaHabil).toBe('2026-12-28');

    const createDenied = await call('/calendar', {
      method: 'POST',
      cookie: lectorCookie,
      body: { anio: 2029, pais: 'PT', nombre: 'Portugal 2029', diasNoLaborables: [0, 6] },
    });
    await expectError(createDenied, 403);

    const cal2026 = list.items.find((c) => c.pais === 'ES' && c.anio === 2026)!;
    const holidayDenied = await call(`/calendar/${cal2026.id}/holidays`, {
      method: 'POST',
      cookie: lectorCookie,
      body: { fecha: '2026-02-28', nombre: 'Día de Andalucía' },
    });
    await expectError(holidayDenied, 403);
  });

  it('ADMINISTRADOR crea calendario, añade festivo, valida 409 duplicado, 422 otro año y 409 concurrencia optimista', async () => {
    const createdRes = await call('/calendar', {
      method: 'POST',
      cookie: adminCookie,
      body: { anio: 2030, pais: 'FR', nombre: 'Calendario Francia 2030', diasNoLaborables: [0, 6] },
    });
    expect(createdRes.status).toBe(201);
    const created = CalendarResponseSchema.parse(await createdRes.json()).calendar;

    // Duplicado (anio, pais) → 409
    const dupCal = await call('/calendar', {
      method: 'POST',
      cookie: adminCookie,
      body: { anio: 2030, pais: 'FR', nombre: 'Duplicado FR 2030', diasNoLaborables: [0, 6] },
    });
    await expectError(dupCal, 409);

    // Añadir festivo válido → 201
    const holRes = await call(`/calendar/${created.id}/holidays`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fecha: '2030-07-14', nombre: 'Fiesta Nacional Francia' },
    });
    expect(holRes.status).toBe(201);
    const holiday = HolidayResponseSchema.parse(await holRes.json()).holiday;

    // Festivo duplicado → 409
    const dupHol = await call(`/calendar/${created.id}/holidays`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fecha: '2030-07-14', nombre: 'Duplicado' },
    });
    await expectError(dupHol, 409);

    // Festivo de otro año → 422
    const wrongYear = await call(`/calendar/${created.id}/holidays`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fecha: '2031-07-14', nombre: 'Año incorrecto' },
    });
    await expectError(wrongYear, 422);

    // Concurrencia optimista en PATCH diasNoLaborables
    const patchOk = await call(`/calendar/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { diasNoLaborables: [0, 5, 6], version: created.version },
    });
    expect(patchOk.status).toBe(200);
    const updated = CalendarResponseSchema.parse(await patchOk.json()).calendar;
    expect(updated.version).toBe(created.version + 1);
    expect(updated.diasNoLaborables).toEqual([0, 5, 6]);

    // Versión obsoleta → 409
    const patchStale = await call(`/calendar/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { diasNoLaborables: [0, 6], version: created.version },
    });
    await expectError(patchStale, 409);

    // Eliminar festivo → 200
    const delHol = await call(`/calendar/${created.id}/holidays/${holiday.id}`, {
      method: 'DELETE',
      cookie: adminCookie,
    });
    expect(delHol.status).toBe(200);
  });
});

describe('SLICE-07 (2) — Plantillas, versiones inmutables, previsualización y envío de prueba (FR-79, FR-80)', () => {
  it('LECTOR recibe 403 en crear/editar/probar plantillas pero puede listar y previsualizar', async () => {
    const listRes = await call('/templates', { cookie: lectorCookie });
    expect(listRes.status).toBe(200);
    const list = TemplatesListResponseSchema.parse(await listRes.json());
    expect(list.items.length).toBeGreaterThanOrEqual(12);
    const first = list.items[0]!;

    const previewRes = await call(`/templates/${first.id}/preview`, {
      method: 'POST',
      cookie: lectorCookie,
      body: {},
    });
    expect(previewRes.status).toBe(200);
    const preview = TemplatePreviewResponseSchema.parse(await previewRes.json()).preview;
    expect(preview.contenidoRenderizado.length).toBeGreaterThan(10);

    await expectError(
      await call('/templates', {
        method: 'POST',
        cookie: lectorCookie,
        body: {
          codigo: 'FACTURA_EMITIDA',
          nombre: 'No permitido',
          tipo: 'CONFIRMACION',
          canal: 'EMAIL',
          idioma: 'pt',
          asunto: 'Fatura {{facturaNumero}}',
          contenido: 'Olá {{contactoNombre}}, segue fatura {{facturaNumero}}.',
        },
      }),
      403,
    );

    await expectError(
      await call(`/templates/${first.id}`, {
        method: 'PATCH',
        cookie: lectorCookie,
        body: { nombre: 'Intento Lector', version: first.version },
      }),
      403,
    );

    await expectError(
      await call(`/templates/${first.id}/test-send`, {
        method: 'POST',
        cookie: lectorCookie,
        body: { destino: 'prueba@cliente.example' },
      }),
      403,
    );
  });

  it('ADMINISTRADOR valida variables (422), versiona (v1→v2→v3 restaurada), prueba sin alterar facturas y triggers protegen versiones', async () => {
    // Crear plantilla en portugués
    const createRes = await call('/templates', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        codigo: 'FACTURA_EMITIDA',
        nombre: 'Fatura emitida (PT)',
        tipo: 'CONFIRMACION',
        canal: 'EMAIL',
        idioma: 'pt',
        asunto: 'Fatura {{facturaNumero}} — {{emisorNombre}}',
        contenido: 'Olá {{contactoNombre}}, enviamos a fatura {{facturaNumero}} de {{facturaImporteTotal}}.',
      },
    });
    expect(createRes.status).toBe(201);
    const tplV1 = TemplateResponseSchema.parse(await createRes.json()).template;
    expect(tplV1.versionActual).toBe(1);
    expect(tplV1.versiones).toHaveLength(1);

    // Variable desconocida o interna → 422
    const invalidVarRes = await call(`/templates/${tplV1.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        contenido: 'Texto con {{comentarioInterno}} prohibido (RB-32).',
        motivoCambio: 'Intento variable prohibida',
        version: tplV1.version,
      },
    });
    await expectError(invalidVarRes, 422);

    // Actualización válida → crea v2
    const updateRes = await call(`/templates/${tplV1.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        asunto: 'Fatura oficial {{facturaNumero}}',
        contenido: 'Caro/a {{contactoNombre}}, fatura {{facturaNumero}} disponível ({{facturaImporteTotal}}).',
        motivoCambio: 'Actualización de tono formal v2',
        version: tplV1.version,
      },
    });
    expect(updateRes.status).toBe(200);
    const tplV2 = TemplateResponseSchema.parse(await updateRes.json()).template;
    expect(tplV2.versionActual).toBe(2);
    expect(tplV2.versiones).toHaveLength(2);

    // Restaurar v1 → crea v3 con el texto de v1
    const restoreRes = await call(`/templates/${tplV1.id}/restore-version`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        numeroVersion: 1,
        motivoCambio: 'Volver al texto aprobado original',
        version: tplV2.version,
      },
    });
    expect(restoreRes.status).toBe(200);
    const tplV3 = TemplateResponseSchema.parse(await restoreRes.json()).template;
    expect(tplV3.versionActual).toBe(3);
    expect(tplV3.versiones).toHaveLength(3);
    expect(tplV3.contenido).toBe(tplV1.contenido);

    // Envío de prueba simulado (es_prueba = 1, facturaId = null, no altera facturas)
    const invoicesCountBefore = await countRows('SELECT COUNT(*) AS n FROM facturas');
    const testSendRes = await call(`/templates/${tplV1.id}/test-send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { destino: 'qa@cliente.example', nombreDestinatario: 'Tester QA' },
    });
    expect(testSendRes.status).toBe(201);
    const testDelivery = TestSendTemplateResponseSchema.parse(await testSendRes.json()).delivery;
    expect(testDelivery.esPrueba).toBe(true);
    expect(testDelivery.claveAviso).toBe('PRUEBA_PLANTILLA');
    expect(testDelivery.facturaId).toBeNull();
    expect(testDelivery.estado).toBe('ENTREGADO');
    expect(await countRows('SELECT COUNT(*) AS n FROM facturas')).toBe(invoicesCountBefore);

    // Triggers SQLite: UPDATE y DELETE en plantillas_notificacion_versiones deben abortar
    const versionId = tplV1.versiones[0]!.id;
    await expect(
      env.DB.prepare('UPDATE plantillas_notificacion_versiones SET contenido = ? WHERE id = ?')
        .bind('hacked', versionId)
        .run(),
    ).rejects.toThrow(/FR-80/);
    await expect(
      env.DB.prepare('DELETE FROM plantillas_notificacion_versiones WHERE id = ?').bind(versionId).run(),
    ).rejects.toThrow(/FR-80/);
  });
});

describe('SLICE-07 (3, 4, 5) — Envío múltiple, entrega PARCIAL, contingencia WhatsApp, aplazamiento RB-03 y reintento NFR-38', () => {
  it('entrega PARCIAL + contingencia WhatsApp + pausa automática + idempotencia + reintento sin duplicación ni pérdida de snapshot', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const validEmail = `normal.${suffix}@cliente.test`;
    const bounceEmail = `rebote.${suffix}@bounce.test`;

    const { clientId, links } = await createActiveClientWithContacts(adminCookie, [
      { email: validEmail, telefono: '+34600111001', consentimientoWhatsApp: false, idioma: 'es' },
      { email: bounceEmail, telefono: '+34600111002', consentimientoWhatsApp: true, idioma: 'es' },
    ]);
    const bounceLink = links[1]!;

    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    const invoiceId = emitted.invoice.id;
    const originalNumber = emitted.invoice.numeroFactura;
    const invoicesCountBefore = await countRows('SELECT COUNT(*) AS n FROM facturas');

    // Enviar con Idempotency-Key en día hábil (2026-12-16 miércoles)
    const idempKey = `send-inv-${uniqueSuffix()}`;
    const sendRes = await call(`/invoices/${invoiceId}/send`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idempKey },
      body: { fechaEnvioSimulada: '2026-12-16', bypassCalendarioLaboral: false },
    });
    expect(sendRes.status).toBe(201);
    const sendBody = SendInvoiceDeliveryResponseSchema.parse(await sendRes.json());
    expect(sendBody.envios).toHaveLength(2);
    expect(sendBody.estadoEntrega).toBe('PARCIAL');
    expect(sendBody.controlComunicacion.recordatoriosPausados).toBe(true);
    expect(sendBody.controlComunicacion.motivoPausa).toBe('REBOTE_EMAIL');

    const okDelivery = sendBody.envios.find((e) => e.destinatario === validEmail)!;
    const bouncedDelivery = sendBody.envios.find((e) => e.destinatario === bounceEmail)!;
    expect(okDelivery.estado).toBe('ENTREGADO');
    expect(bouncedDelivery.estado).toBe('FALLIDO');
    expect(bouncedDelivery.whatsappContingenciaEstado).toBe('ENVIADO');
    expect(bouncedDelivery.intentos.map((i) => [i.tipoIntento, i.canal, i.resultado])).toEqual([
      ['ENVIO_INICIAL', 'EMAIL', 'REBOTADO_PERMANENTE'],
      ['CONTINGENCIA_WHATSAPP', 'WHATSAPP', 'ENVIADO'],
    ]);

    // Repetir misma petición con misma Idempotency-Key → NO duplica registros ni intentos
    const deliveriesCountBeforeReplay = await countRows('SELECT COUNT(*) AS n FROM registros_envio WHERE factura_id = ?', invoiceId);
    const attemptsCountBeforeReplay = await countRows(
      'SELECT COUNT(*) AS n FROM intentos_envio ie JOIN registros_envio re ON re.id = ie.registro_envio_id WHERE re.factura_id = ?',
      invoiceId,
    );
    const replayRes = await call(`/invoices/${invoiceId}/send`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idempKey },
      body: { fechaEnvioSimulada: '2026-12-16', bypassCalendarioLaboral: false },
    });
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get('Idempotency-Replayed')).toBe('true');
    expect(await countRows('SELECT COUNT(*) AS n FROM registros_envio WHERE factura_id = ?', invoiceId)).toBe(deliveriesCountBeforeReplay);
    expect(
      await countRows(
        'SELECT COUNT(*) AS n FROM intentos_envio ie JOIN registros_envio re ON re.id = ie.registro_envio_id WHERE re.factura_id = ?',
        invoiceId,
      ),
    ).toBe(attemptsCountBeforeReplay);

    // Corregir el email del contacto rebotado y ejecutar reintento con usarEmailActualizadoContacto = true (NFR-38, RB-13)
    const fixedEmail = `corregido.${suffix}@cliente.test`;
    const patchContact = await call(`/contacts/${bounceLink.personaContactoId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { email: fixedEmail, version: bounceLink.personaVersion },
    });
    expect(patchContact.status).toBe(200);

    const retryRes = await call(`/communications/${bouncedDelivery.id}/retry`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': `retry-${uniqueSuffix()}` },
      body: { usarEmailActualizadoContacto: true, fechaEnvioSimulada: '2026-12-17' },
    });
    expect(retryRes.status).toBe(200);
    const retryBody = RetryDeliveryResponseSchema.parse(await retryRes.json());
    expect(retryBody.delivery.estado).toBe('ENTREGADO');
    // RB-13: snapshot original destinatario permanece intacto; nuevo email queda en intentos_envio.destino_usado
    expect(retryBody.delivery.destinatario).toBe(bounceEmail);
    const lastAttempt = retryBody.delivery.intentos[retryBody.delivery.intentos.length - 1]!;
    expect(lastAttempt.tipoIntento).toBe('REINTENTO');
    expect(lastAttempt.destinoUsado).toBe(fixedEmail);
    expect(lastAttempt.resultado).toBe('ENTREGADO');

    // EntregaEstadoObserver actualiza la factura de PARCIAL → ENTREGADA sin alterar número ni crear nueva factura
    expect(retryBody.estadoEntregaFactura).toBe('ENTREGADA');
    const refreshedInvoice = await getInvoice(adminCookie, invoiceId);
    expect(refreshedInvoice.estadoEntrega).toBe('ENTREGADA');
    expect(refreshedInvoice.numeroFactura).toBe(originalNumber);
    expect(await countRows('SELECT COUNT(*) AS n FROM facturas')).toBe(invoicesCountBefore);

    // Triggers SQLite en registros_envio e intentos_envio
    await expect(
      env.DB.prepare('UPDATE registros_envio SET destinatario = ? WHERE id = ?').bind('otro@x.test', bouncedDelivery.id).run(),
    ).rejects.toThrow(/RB-13/);
    await expect(env.DB.prepare('DELETE FROM registros_envio WHERE id = ?').bind(bouncedDelivery.id).run()).rejects.toThrow(/RB-13/);
    await expect(
      env.DB.prepare('UPDATE intentos_envio SET resultado = ? WHERE id = ?').bind('ENTREGADO', lastAttempt.id).run(),
    ).rejects.toThrow(/FR-59/);
    await expect(env.DB.prepare('DELETE FROM intentos_envio WHERE id = ?').bind(lastAttempt.id).run()).rejects.toThrow(/FR-59/);
  });

  it('contacto rebotado SIN consentimiento WhatsApp registra OMITIDO_SIN_CONSENTIMIENTO (RB-09)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId } = await createActiveClientWithContacts(adminCookie, [
      { email: `noconsent.${suffix}@bounce.test`, telefono: '+34600111999', consentimientoWhatsApp: false, idioma: 'es' },
    ]);
    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    const sendRes = await call(`/invoices/${emitted.invoice.id}/send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaEnvioSimulada: '2026-12-16' },
    });
    expect(sendRes.status).toBe(201);
    const body = SendInvoiceDeliveryResponseSchema.parse(await sendRes.json());
    expect(body.estadoEntrega).toBe('FALLIDA');
    expect(body.envios[0]!.whatsappContingenciaEstado).toBe('OMITIDO_SIN_CONSENTIMIENTO');
    expect(body.envios[0]!.intentos.map((i) => i.resultado)).toEqual(['REBOTADO_PERMANENTE', 'OMITIDO_SIN_CONSENTIMIENTO']);
  });

  it('aplazamiento por festivo 2026-12-25 → 2026-12-28 con intento APLAZADO_FESTIVO y estadoEntrega PENDIENTE (RB-03)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId } = await createActiveClientWithContacts(adminCookie, [
      { email: `festivo.${suffix}@cliente.test`, idioma: 'es' },
    ]);
    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    const sendRes = await call(`/invoices/${emitted.invoice.id}/send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaEnvioSimulada: '2026-12-25', bypassCalendarioLaboral: false },
    });
    expect(sendRes.status).toBe(201);
    const body = SendInvoiceDeliveryResponseSchema.parse(await sendRes.json());
    expect(body.estadoEntrega).toBe('PENDIENTE');
    const delivery = body.envios[0]!;
    expect(delivery.estado).toBe('PENDIENTE');
    expect(delivery.aplazadoDesdeFecha).toBe('2026-12-25');
    expect(delivery.fechaProgramada).toBe('2026-12-28');
    expect(delivery.intentos[0]).toMatchObject({ tipoIntento: 'APLAZADO_FESTIVO', resultado: 'APLAZADO' });
  });

  it('cliente sin contactos de facturación activos al enviar devuelve advertencia SIN_CONTACTOS_FACTURACION y estadoEntrega PENDIENTE (FR-32)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId, links } = await createActiveClientWithContacts(adminCookie, [
      { email: `temp.${suffix}@cliente.test`, idioma: 'es' },
    ]);
    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    // Desactivamos el vínculo directamente para simular escenario sin contactos activos de facturación tras emitir
    await env.DB.prepare('UPDATE clientes_contactos SET activo = 0 WHERE id = ?').bind(links[0]!.linkId).run();

    const sendRes = await call(`/invoices/${emitted.invoice.id}/send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaEnvioSimulada: '2026-12-16' },
    });
    expect(sendRes.status).toBe(201);
    const body = SendInvoiceDeliveryResponseSchema.parse(await sendRes.json());
    expect(body.envios).toEqual([]);
    expect(body.estadoEntrega).toBe('PENDIENTE');
    expect(body.advertencias.some((a) => a.codigo === 'SIN_CONTACTOS_FACTURACION')).toBe(true);
  });
});

describe('SLICE-07 (6, 7) — Cartera RBAC, pausas manuales de recordatorios y emisión con envío automático (NFR-45, RB-02, A-17)', () => {
  it('LECTOR de otra cartera recibe 403 en entregas/envío/reintento ajenos y solo lista su cartera; pausa/reanudación exclusiva de ADMIN+', async () => {
    const lectorA = await newLector('Lector Cartera A');
    const lectorB = await newLector('Lector Cartera B');
    const suffix = uniqueSuffix().toLowerCase();

    const { clientId: clientA } = await createActiveClientWithContacts(
      adminCookie,
      [{ email: `cartera.a.${suffix}@fail.test`, idioma: 'es' }],
      lectorA.id,
    );
    const emittedA = await createAndEmitInvoice(adminCookie, clientA);
    const sendA = await call(`/invoices/${emittedA.invoice.id}/send`, {
      method: 'POST',
      cookie: lectorA.cookie,
      body: { fechaEnvioSimulada: '2026-12-16' },
    });
    expect(sendA.status).toBe(201);
    const deliveryA = SendInvoiceDeliveryResponseSchema.parse(await sendA.json()).envios[0]!;

    // Lector B (otra cartera) → 403 en deliveries, send, getDelivery, retry
    await expectError(await call(`/invoices/${emittedA.invoice.id}/deliveries`, { cookie: lectorB.cookie }), 403);
    await expectError(
      await call(`/invoices/${emittedA.invoice.id}/send`, { method: 'POST', cookie: lectorB.cookie, body: {} }),
      403,
    );
    await expectError(await call(`/communications/${deliveryA.id}`, { cookie: lectorB.cookie }), 403);
    await expectError(
      await call(`/communications/${deliveryA.id}/retry`, { method: 'POST', cookie: lectorB.cookie, body: {} }),
      403,
    );

    // Lector B listando /communications no ve el envío de Lector A; Lector A sí lo ve
    const listB = DeliveriesListResponseSchema.parse(await (await call('/communications?limit=100', { cookie: lectorB.cookie })).json());
    expect(listB.items.some((d) => d.id === deliveryA.id)).toBe(false);
    const listA = DeliveriesListResponseSchema.parse(await (await call('/communications?limit=100', { cookie: lectorA.cookie })).json());
    expect(listA.items.some((d) => d.id === deliveryA.id)).toBe(true);

    // Detalle por Lector A → 200
    const getA = await call(`/communications/${deliveryA.id}`, { cookie: lectorA.cookie });
    expect(getA.status).toBe(200);
    expect(DeliveryDetailResponseSchema.parse(await getA.json()).delivery.id).toBe(deliveryA.id);

    // Pausa y reanudación de recordatorios: 403 para LECTOR, 200 + auditoría para ADMIN
    await expectError(
      await call(`/invoices/${emittedA.invoice.id}/reminders/pause`, {
        method: 'POST',
        cookie: lectorA.cookie,
        body: { detalle: 'Intento de lector no permitido' },
      }),
      403,
    );

    const pauseRes = await call(`/invoices/${emittedA.invoice.id}/reminders/pause`, {
      method: 'POST',
      cookie: adminCookie,
      body: { detalle: 'Cliente en renegociación temporal', fechaRevision: '2027-01-15' },
    });
    expect(pauseRes.status).toBe(200);
    const paused = CommunicationControlResponseSchema.parse(await pauseRes.json()).controlComunicacion;
    expect(paused.recordatoriosPausados).toBe(true);
    expect(paused.motivoPausa).toBe('MANUAL');
    expect((await auditByRequest(pauseRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toContain('REMINDERS_PAUSED');

    await expectError(
      await call(`/invoices/${emittedA.invoice.id}/reminders/resume`, {
        method: 'POST',
        cookie: lectorA.cookie,
        body: { motivo: 'Intento de lector' },
      }),
      403,
    );

    const resumeRes = await call(`/invoices/${emittedA.invoice.id}/reminders/resume`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Acuerdo cerrado, reanudar recordatorios' },
    });
    expect(resumeRes.status).toBe(200);
    const resumed = CommunicationControlResponseSchema.parse(await resumeRes.json()).controlComunicacion;
    expect(resumed.recordatoriosPausados).toBe(false);
    expect((await auditByRequest(resumeRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toContain('REMINDERS_RESUMED');
  });

  it('POST /invoices/:id/emit con enviarAutomaticamente=true sella PDF en R2 y tolera rebote sin revertir emisión (A-17)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId } = await createActiveClientWithContacts(adminCookie, [
      { email: `auto.rebote.${suffix}@bounce.test`, telefono: '+34600222333', consentimientoWhatsApp: true, idioma: 'es' },
    ]);

    const emitted = await createAndEmitInvoice(adminCookie, clientId, {
      enviarAutomaticamente: true,
      fechaEnvioSimulada: '2026-12-16',
    });

    expect(emitted.invoice.estado).toBe('EMITIDA');
    expect(emitted.invoice.numeroFactura).toMatch(/^FAC-2026-/);
    expect(emitted.invoice.pdfDocumentId).not.toBeNull();
    expect(emitted.invoice.estadoEntrega).toBe('FALLIDA');

    const deliveriesRes = await call(`/invoices/${emitted.invoice.id}/deliveries`, { cookie: adminCookie });
    expect(deliveriesRes.status).toBe(200);
    const deliveries = InvoiceDeliveriesResponseSchema.parse(await deliveriesRes.json());
    expect(deliveries.envios).toHaveLength(1);
    expect(deliveries.envios[0]!.whatsappContingenciaEstado).toBe('ENVIADO');
    expect(deliveries.controlComunicacion.recordatoriosPausados).toBe(true);
    expect(deliveries.controlComunicacion.motivoPausa).toBe('REBOTE_EMAIL');
  });

  it('POST /invoices/:id/emit con enviarAutomaticamente=true y sin correo utilizable emite 200, sella PDF y deja estadoEntrega PENDIENTE (FR-32)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId, links } = await createActiveClientWithContacts(adminCookie, [
      { email: `sinemail.${suffix}@cliente.test`, idioma: 'es' },
    ]);
    // Simulamos contacto de facturación activo pero sin canal email utilizable (mismo patrón FR-32 de SLICE-05).
    await env.DB.prepare('UPDATE personas_contacto SET email = ? WHERE id = ?')
      .bind(`sin-correo-${suffix}`, links[0]!.personaContactoId)
      .run();

    const emitted = await createAndEmitInvoice(adminCookie, clientId, {
      enviarAutomaticamente: true,
      fechaEnvioSimulada: '2026-12-16',
    });

    expect(emitted.invoice.estado).toBe('EMITIDA');
    expect(emitted.invoice.pdfDocumentId).not.toBeNull();
    expect(emitted.invoice.estadoEntrega).toBe('PENDIENTE');
    expect(emitted.advertencias.some((a) => a.codigo === 'SIN_EMAIL_UTILIZABLE')).toBe(true);

    const deliveries = InvoiceDeliveriesResponseSchema.parse(
      await (await call(`/invoices/${emitted.invoice.id}/deliveries`, { cookie: adminCookie })).json(),
    );
    expect(deliveries.envios).toEqual([]);
  });
});

/** Clona una fila (misma tabla) aplicando sobrescrituras; columnas leídas de `PRAGMA table_info`. */
async function cloneRow(table: string, sourceId: string, overrides: Record<string, unknown>): Promise<void> {
  const cols = (await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()).results.map((c) => c.name);
  const source = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(sourceId).first<Record<string, unknown>>();
  expect(source).not.toBeNull();
  const values = cols.map((c) => (c in overrides ? overrides[c] : source![c]) ?? null);
  await env.DB.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(...values)
    .run();
}

describe('SLICE-07 (auditoría) — PDF legal previo al envío, idempotencia concurrente y contingencia WhatsApp sin duplicados', () => {
  it('factura emitida previa sin PDF sellado: el envío sella una sola vez el FACTURA_PDF en R2 y lo referencia (§3.3)', async () => {
    const SEED_INVOICE_ID = '66000000-0000-4000-8000-000000000001';
    const legacyId = crypto.randomUUID();
    const numero = `FAC-2026-9${String(Math.floor(Math.random() * 100_000)).padStart(5, '0')}`;
    await cloneRow('facturas', SEED_INVOICE_ID, { id: legacyId, numero_factura: numero, ruta_pdf: null, estado_entrega: 'PENDIENTE' });
    const lines = await env.DB.prepare('SELECT id FROM lineas_factura WHERE factura_id = ?').bind(SEED_INVOICE_ID).all<{ id: string }>();
    for (const line of lines.results) {
      await cloneRow('lineas_factura', line.id, { id: crypto.randomUUID(), factura_id: legacyId });
    }
    expect(await countRows("SELECT COUNT(*) AS n FROM documentos WHERE tipo_documento = 'FACTURA_PDF' AND entidad_id = ?", legacyId)).toBe(0);

    const sendRes = await call(`/invoices/${legacyId}/send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaEnvioSimulada: '2026-12-16', bypassCalendarioLaboral: true },
    });
    expect(sendRes.status).toBe(201);
    const body = SendInvoiceDeliveryResponseSchema.parse(await sendRes.json());
    expect(body.envios.length).toBeGreaterThan(0);

    const pdf = await env.DB.prepare("SELECT id, r2_key FROM documentos WHERE tipo_documento = 'FACTURA_PDF' AND entidad_id = ?")
      .bind(legacyId)
      .first<{ id: string; r2_key: string }>();
    expect(pdf).not.toBeNull();
    expect(await env.STORAGE.head(pdf!.r2_key)).not.toBeNull();
    expect((await auditByRequest(sendRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toContain('INVOICE_PDF_GENERATED');

    // Un segundo envío reutiliza el mismo PDF inmutable (no se vuelve a sellar).
    const again = await call(`/invoices/${legacyId}/send`, {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaEnvioSimulada: '2026-12-17', bypassCalendarioLaboral: true },
    });
    expect(again.status).toBe(201);
    expect(await countRows("SELECT COUNT(*) AS n FROM documentos WHERE tipo_documento = 'FACTURA_PDF' AND entidad_id = ?", legacyId)).toBe(1);
  });

  it('misma Idempotency-Key con un envío aún en curso → 409 IDEMPOTENCY_IN_PROGRESS sin duplicar registros (NFR-05)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId, links } = await createActiveClientWithContacts(adminCookie, [
      { email: `concurrente.${suffix}@cliente.test`, idioma: 'es' },
    ]);
    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    const invoiceId = emitted.invoice.id;
    const key = `send-concurrent-${uniqueSuffix()}`;
    const now = new Date().toISOString();

    // Simula la petición «gemela» a medio despachar: ya insertó su registro con la clave derivada
    // pero todavía no ha guardado la respuesta idempotente.
    await env.DB.prepare(
      `INSERT INTO registros_envio (id, factura_id, cliente_id, persona_contacto_id, clave_aviso, clave_idempotencia, canal,
        nombre_destinatario, destinatario, idioma_aplicado, contenido_renderizado, estado, fecha_programada, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'FACTURA_EMITIDA', ?, 'EMAIL', 'En curso', ?, 'es', 'En curso', 'PENDIENTE', '2026-12-16', ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        invoiceId,
        clientId,
        links[0]!.personaContactoId,
        `${SEED_IDS.ADMIN}:${invoiceId}:${key}:${links[0]!.personaContactoId}`,
        `concurrente.${suffix}@cliente.test`,
        now,
        now,
      )
      .run();

    const res = await call(`/invoices/${invoiceId}/send`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': key },
      body: { fechaEnvioSimulada: '2026-12-16' },
    });
    const error = await expectError(res, 409);
    expect(error.details).toMatchObject({ conflictType: 'IDEMPOTENCY_IN_PROGRESS' });
    expect(await countRows('SELECT COUNT(*) AS n FROM registros_envio WHERE factura_id = ?', invoiceId)).toBe(1);
  });

  it('reintento de rebote con omisión idéntica no repite OMITIDO_*; tras registrar consentimiento sí envía la contingencia (RB-09)', async () => {
    const suffix = uniqueSuffix().toLowerCase();
    const { clientId, links } = await createActiveClientWithContacts(adminCookie, [
      { email: `reintento.${suffix}@bounce.test`, telefono: '+34600333444', consentimientoWhatsApp: false, idioma: 'es' },
    ]);
    const emitted = await createAndEmitInvoice(adminCookie, clientId);
    const sendBody = SendInvoiceDeliveryResponseSchema.parse(
      await (
        await call(`/invoices/${emitted.invoice.id}/send`, {
          method: 'POST',
          cookie: adminCookie,
          body: { fechaEnvioSimulada: '2026-12-16' },
        })
      ).json(),
    );
    const delivery = sendBody.envios[0]!;
    expect(delivery.whatsappContingenciaEstado).toBe('OMITIDO_SIN_CONSENTIMIENTO');

    // Reintento al mismo buzón rebotado sin cambios en el contacto → solo un nuevo REBOTADO_PERMANENTE.
    const retry1 = RetryDeliveryResponseSchema.parse(
      await (
        await call(`/communications/${delivery.id}/retry`, {
          method: 'POST',
          cookie: adminCookie,
          body: { fechaEnvioSimulada: '2026-12-17' },
        })
      ).json(),
    );
    expect(retry1.delivery.intentos.map((i) => i.resultado)).toEqual([
      'REBOTADO_PERMANENTE',
      'OMITIDO_SIN_CONSENTIMIENTO',
      'REBOTADO_PERMANENTE',
    ]);
    expect(retry1.delivery.whatsappContingenciaEstado).toBe('OMITIDO_SIN_CONSENTIMIENTO');

    // Se registra el consentimiento → el siguiente rebote sí dispara la contingencia, y la entrega sigue FALLIDA (Q-10).
    await env.DB.prepare('UPDATE clientes_contactos SET consentimiento_whatsapp = 1 WHERE id = ?').bind(links[0]!.linkId).run();
    const retry2 = RetryDeliveryResponseSchema.parse(
      await (
        await call(`/communications/${delivery.id}/retry`, {
          method: 'POST',
          cookie: adminCookie,
          body: { fechaEnvioSimulada: '2026-12-17' },
        })
      ).json(),
    );
    expect(retry2.delivery.intentos.slice(-2).map((i) => [i.tipoIntento, i.resultado])).toEqual([
      ['REINTENTO', 'REBOTADO_PERMANENTE'],
      ['CONTINGENCIA_WHATSAPP', 'ENVIADO'],
    ]);
    expect(retry2.delivery.estado).toBe('FALLIDO');
    expect(retry2.delivery.whatsappContingenciaEstado).toBe('ENVIADO');
    expect(retry2.estadoEntregaFactura).toBe('FALLIDA');
  });
});
