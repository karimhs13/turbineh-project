import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientTagsResponseSchema } from '../../src/shared/schemas/clients';
import { ClientContactLinkResponseSchema, ContactResponseSchema, ContactsListResponseSchema } from '../../src/shared/schemas/contacts';
import { TagResponseSchema, TagsListResponseSchema } from '../../src/shared/schemas/tags';
import { api, auditByRequest, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import {
  CLIENT_SEED,
  countRows,
  createClient,
  expectError,
  expectForbiddenAudited,
  getClient,
  linkNewContact,
  newLector,
  uniqueSuffix,
} from './client-helpers';

let adminCookie = '';
let lectorCookie = '';

beforeAll(async () => {
  await ensureSeed();
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
  [adminCookie, lectorCookie] = await Promise.all([loginOk('admin@turbineh.com'), loginOk('lector@turbineh.com')]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Cliente ACTIVO con exactamente un contacto de facturación activo. */
async function activeClientWithOneBillingContact(cookie: string) {
  const client = await createClient(cookie);
  const link = await linkNewContact(cookie, client.id, { rol: 'FACTURACION' });
  const activated = await api(`/clients/${client.id}/state`, { method: 'POST', cookie, body: { estado: 'ACTIVO', version: 1 } });
  expect(activated.status).toBe(200);
  return { client, link };
}

describe('Relación N:M PersonaContacto ↔ Cliente (FR-45, A-10)', () => {
  it('una persona vinculada a dos clientes conserva rol, idioma y consentimiento independientes por empresa', async () => {
    const a = await createClient(adminCookie);
    const b = await createClient(adminCookie);
    const email = `compartida.${uniqueSuffix().toLowerCase()}@grupo.example`;
    const created = await api('/contacts', { method: 'POST', cookie: adminCookie, body: { nombre: 'Persona Compartida', email, telefono: '+34 611 222 333' } });
    expect(created.status).toBe(201);
    const { contact } = ContactResponseSchema.parse(await created.json());
    expect(contact).toMatchObject({ telefono: '+34611222333', telefonoValido: true, activo: true, version: 1 });

    const linkA = await api(`/clients/${a.id}/contacts`, {
      method: 'POST',
      cookie: adminCookie,
      body: { mode: 'existing', personaContactoId: contact.id, rol: 'FACTURACION', idioma: 'es', consentimientoWhatsApp: true },
    });
    const linkB = await api(`/clients/${b.id}/contacts`, {
      method: 'POST',
      cookie: adminCookie,
      body: { mode: 'existing', personaContactoId: contact.id, rol: 'TECNICO', idioma: 'fr', consentimientoWhatsApp: false },
    });
    expect(linkA.status).toBe(201);
    expect(linkB.status).toBe(201);
    const la = ClientContactLinkResponseSchema.parse(await linkA.json()).link;
    const lb = ClientContactLinkResponseSchema.parse(await linkB.json()).link;
    expect(la).toMatchObject({ rol: 'FACTURACION', idioma: 'es', consentimientoWhatsApp: true });
    expect(la.fechaConsentimiento).toMatch(/Z$/);
    expect(lb).toMatchObject({ rol: 'TECNICO', idioma: 'fr', consentimientoWhatsApp: false, fechaConsentimiento: null });

    // Cambiar el vínculo de A no altera el de B.
    await api(`/clients/${a.id}/contacts/${la.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { idioma: 'en', consentimientoWhatsApp: false } });
    const detailB = await getClient(adminCookie, b.id);
    expect(detailB.contactos.find((c) => c.personaContactoId === contact.id)).toMatchObject({ rol: 'TECNICO', idioma: 'fr' });
    const detailA = await getClient(adminCookie, a.id);
    expect(detailA.contactos.find((c) => c.personaContactoId === contact.id)).toMatchObject({ idioma: 'en', consentimientoWhatsApp: false, fechaConsentimiento: null });

    // Volver a vincular la misma persona al mismo cliente → 409 (usar el vínculo existente).
    const again = await api(`/clients/${a.id}/contacts`, {
      method: 'POST',
      cookie: adminCookie,
      body: { mode: 'existing', personaContactoId: contact.id, rol: 'OTRO', idioma: 'es', consentimientoWhatsApp: false },
    });
    expect((await expectError(again, 409)).details).toMatchObject({ conflictType: 'CONTACT_ALREADY_LINKED', linkId: la.linkId });
  });

  it('email duplicado en POST /contacts → 409 con existingContact para reutilización (sin empresas)', async () => {
    const response = await api('/contacts', {
      method: 'POST',
      cookie: lectorCookie,
      body: { nombre: 'Otra Marta', email: 'MARTA.ROLDAN@nortesolar.example' },
    });
    const error = await expectError(response, 409);
    expect(error.message).toBe('Ya existe una persona de contacto con ese correo electrónico. Puede vincularla directamente a este cliente.');
    expect(error.details).toEqual({
      conflictType: 'DUPLICATE_CONTACT_EMAIL',
      existingContact: { id: '30000000-0000-4000-8000-000000000001', nombre: 'Marta Roldán', email: 'marta.roldan@nortesolar.example', activo: true },
    });
  });

  it('GET /contacts: el LECTOR solo ve contactos de su cartera o creados por él; el ADMIN ve todos', async () => {
    const lector = await newLector('Lector Contactos');
    const own = await createClient(lector.cookie);
    const mine = await linkNewContact(lector.cookie, own.id);
    const lectorList = ContactsListResponseSchema.parse(await (await api('/contacts?pageSize=100', { cookie: lector.cookie })).json());
    expect(lectorList.items.map((c) => c.id)).toEqual([mine.personaContactoId]);
    const adminList = ContactsListResponseSchema.parse(await (await api(`/contacts?search=${encodeURIComponent(mine.email)}`, { cookie: adminCookie })).json());
    expect(adminList.items.map((c) => c.id)).toEqual([mine.personaContactoId]);
    const lucia = ContactsListResponseSchema.parse(await (await api('/contacts?pageSize=100', { cookie: lectorCookie })).json());
    expect(lucia.items.some((c) => c.id === '30000000-0000-4000-8000-000000000004')).toBe(false); // Lukas (Helvetia, otra cartera)
    expect(lucia.items.some((c) => c.id === '30000000-0000-4000-8000-000000000003')).toBe(true); // Sofía (Alba, su cartera)
  });
});

describe('Bloqueo RB-05 — único contacto de facturación activo', () => {
  it('cliente ACTIVO con 1 contacto: DELETE, cambio de rol, activo:false y desactivación global → 422', async () => {
    const { client, link } = await activeClientWithOneBillingContact(adminCookie);
    const expectRb05 = async (response: Response) => {
      const error = await expectError(response, 422);
      expect(error.message).toBe('No se puede eliminar ni desactivar el único contacto de facturación activo de un cliente en estado ACTIVO.');
      expect(error.details).toMatchObject({ rule: 'RB-05', affectedClientIds: [client.id] });
    };
    await expectRb05(await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'DELETE', cookie: adminCookie }));
    await expectRb05(await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { rol: 'COMERCIAL' } }));
    await expectRb05(await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { activo: false } }));
    await expectRb05(
      await api(`/contacts/${link.personaContactoId}/deactivate`, {
        method: 'POST',
        cookie: adminCookie,
        body: { motivo: 'Deja la empresa', version: link.personaVersion },
      }),
    );
    const detail = await getClient(adminCookie, client.id);
    expect(detail.contactos[0]).toMatchObject({ activo: true, rol: 'FACTURACION', personaActiva: true });
  });

  it('con un segundo contacto de facturación sí permite desactivar el primero (sin borrado físico) y reactivarlo («Deshacer»)', async () => {
    const { client, link } = await activeClientWithOneBillingContact(adminCookie);
    await linkNewContact(adminCookie, client.id, { rol: 'FACTURACION' });

    const deactivated = await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'DELETE', cookie: adminCookie });
    expect(deactivated.status).toBe(200);
    expect(ClientContactLinkResponseSchema.parse(await deactivated.json()).link.activo).toBe(false);
    expect(await countRows('SELECT COUNT(*) AS n FROM clientes_contactos WHERE id = ?', link.linkId)).toBe(1);
    expect((await auditByRequest(deactivated.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['CLIENT_CONTACT_DEACTIVATED']);

    const undo = await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { activo: true } });
    expect(undo.status).toBe(200);
    expect(ClientContactLinkResponseSchema.parse(await undo.json()).link.activo).toBe(true);
    expect((await getClient(adminCookie, client.id)).billingReadiness.contactosFacturacionActivosCount).toBe(2);
  });

  it('desactivación global de la persona permitida si el cliente no está ACTIVO, y reactivación con versión', async () => {
    const client = await createClient(adminCookie);
    const link = await linkNewContact(adminCookie, client.id, { rol: 'FACTURACION' });
    const off = await api(`/contacts/${link.personaContactoId}/deactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Baja de la persona', version: 1 } });
    expect(off.status).toBe(200);
    expect(ContactResponseSchema.parse(await off.json()).contact).toMatchObject({ activo: false, version: 2 });
    expect((await getClient(adminCookie, client.id)).billingReadiness.contactosFacturacionActivosCount).toBe(0);
    const stale = await api(`/contacts/${link.personaContactoId}/reactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Vuelve a la empresa', version: 1 } });
    expect((await expectError(stale, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 2 });
    const on = await api(`/contacts/${link.personaContactoId}/reactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Vuelve a la empresa', version: 2 } });
    expect(on.status).toBe(200);
    expect(ContactResponseSchema.parse(await on.json()).contact.activo).toBe(true);
  });
});

describe('Consentimiento WhatsApp (RB-09, FR-32)', () => {
  it('activar con teléfono ausente o inválido → 422; con E.164 válido → 200 con fechaConsentimiento UTC y auditoría', async () => {
    const client = await createClient(adminCookie);
    const noPhone = await api(`/clients/${client.id}/contacts`, {
      method: 'POST',
      cookie: adminCookie,
      body: { mode: 'new', nombre: 'Sin Teléfono', email: `sin.tel.${uniqueSuffix().toLowerCase()}@cliente.example`, rol: 'FACTURACION', idioma: 'es', consentimientoWhatsApp: true },
    });
    const rb09 = await expectError(noPhone, 422);
    expect(rb09.details).toEqual({ rule: 'RB-09' });
    expect(rb09.message).toMatch(/formato internacional/);

    const link = await linkNewContact(adminCookie, client.id, { telefono: '600111222' });
    expect(link.telefonoValido).toBe(false);
    const invalid = await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { consentimientoWhatsApp: true } });
    expect((await expectError(invalid, 422)).details).toEqual({ rule: 'RB-09' });

    const phone = await api(`/contacts/${link.personaContactoId}`, { method: 'PATCH', cookie: adminCookie, body: { telefono: '+34 600 111 222', version: link.personaVersion } });
    expect(phone.status).toBe(200);
    expect(ContactResponseSchema.parse(await phone.json()).contact).toMatchObject({ telefono: '+34600111222', telefonoValido: true });

    const ok = await api(`/clients/${client.id}/contacts/${link.linkId}`, { method: 'PATCH', cookie: adminCookie, body: { consentimientoWhatsApp: true } });
    expect(ok.status).toBe(200);
    const updated = ClientContactLinkResponseSchema.parse(await ok.json()).link;
    expect(updated.consentimientoWhatsApp).toBe(true);
    expect(updated.fechaConsentimiento).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const audit = await auditByRequest(ok.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['CLIENT_CONTACT_CONSENT_CHANGED']);
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ consentimientoWhatsApp: true, clienteId: client.id });
    expect((await getClient(adminCookie, client.id)).billingReadiness.tieneWhatsAppUtilizable).toBe(true);

    // El teléfono vuelve a ser inválido: el consentimiento queda registrado pero inutilizable, con advertencia.
    await api(`/contacts/${link.personaContactoId}`, { method: 'PATCH', cookie: adminCookie, body: { telefono: '600111222', version: link.personaVersion + 1 } });
    const readiness = (await getClient(adminCookie, client.id)).billingReadiness;
    expect(readiness.tieneWhatsAppUtilizable).toBe(false);
    expect(readiness.advertencias.join(' ')).toMatch(/WhatsApp no utilizable/);
  });
});

describe('Contacto compartido entre carteras', () => {
  it('LECTOR no puede editar globalmente una persona vinculada a otra cartera (403 + AUTHZ_DENIED) pero sí su propio vínculo', async () => {
    // Marta Roldán: Norte Solar (cartera de Lucía) y Helvetia (cartera de Javier).
    const denied = await api('/contacts/30000000-0000-4000-8000-000000000001', {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { nombre: 'Marta R. Editada', version: 1 },
    });
    const extra = await expectForbiddenAudited(denied, SEED_IDS.LECTOR);
    expect(extra).toMatchObject({ operacion: 'contacts.update', clientesFueraDeAlcance: [CLIENT_SEED.HELVETIA] });

    const detail = await getClient(lectorCookie, CLIENT_SEED.NORTE_SOLAR);
    const marta = detail.contactos.find((c) => c.personaContactoId === '30000000-0000-4000-8000-000000000001');
    expect(marta?.editableGlobalmente).toBe(false);
    const own = await api(`/clients/${CLIENT_SEED.NORTE_SOLAR}/contacts/${marta?.linkId ?? ''}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { idioma: marta?.idioma === 'en' ? 'es' : 'en' },
    });
    expect(own.status).toBe(200);
    await api(`/clients/${CLIENT_SEED.NORTE_SOLAR}/contacts/${marta?.linkId ?? ''}`, { method: 'PATCH', cookie: lectorCookie, body: { idioma: 'es' } });
  });
});

describe('Etiquetas operativas (FR-82, RB-31)', () => {
  it('LECTOR no crea (403); ADMIN: "Pagada"/"ACTIVO" → 422, "Estratégico" → 201; LECTOR la asigna/desasigna en su cliente y 403 en ajeno', async () => {
    const lector = await newLector('Lector Etiquetas');
    const lectorClient = await createClient(lector.cookie);
    const nombre = `Estratégico ${uniqueSuffix()}`;

    const denied = await api('/tags', { method: 'POST', cookie: lector.cookie, body: { nombre, color: 'rose' } });
    expect(await expectForbiddenAudited(denied, lector.id)).toMatchObject({ permisoRequerido: 'clients.tags.manage' });

    for (const reservado of ['Pagada', 'ACTIVO', 'baja-solicitada']) {
      const error = await expectError(await api('/tags', { method: 'POST', cookie: adminCookie, body: { nombre: reservado } }), 422);
      expect(error.message).toBe('El nombre de la etiqueta operativa no puede coincidir con un estado contable o de cliente.');
      expect(error.details).toEqual({ rule: 'RB-31' });
    }

    const created = await api('/tags', { method: 'POST', cookie: adminCookie, body: { nombre, color: 'rose', descripcion: 'Cuenta estratégica' } });
    expect(created.status).toBe(201);
    const { tag } = TagResponseSchema.parse(await created.json());
    expect(tag).toMatchObject({ nombre, color: 'rose', clientesCount: 0 });
    expect((await auditByRequest(created.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['TAG_CREATED']);
    await expectError(await api('/tags', { method: 'POST', cookie: adminCookie, body: { nombre: nombre.toLowerCase() } }), 409);

    const assigned = await api(`/clients/${lectorClient.id}/tags/${tag.id}`, { method: 'POST', cookie: lector.cookie });
    expect(assigned.status).toBe(200);
    expect(ClientTagsResponseSchema.parse(await assigned.json()).etiquetas.map((t) => t.id)).toEqual([tag.id]);
    expect((await auditByRequest(assigned.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['CLIENT_TAG_ASSIGNED']);
    const idempotent = await api(`/clients/${lectorClient.id}/tags/${tag.id}`, { method: 'POST', cookie: lector.cookie });
    expect(idempotent.status).toBe(200);
    expect(await auditByRequest(idempotent.headers.get('X-Request-Id'))).toEqual([]);

    const tags = TagsListResponseSchema.parse(await (await api('/tags', { cookie: lector.cookie })).json());
    expect(tags.items.find((t) => t.id === tag.id)?.clientesCount).toBe(1);

    const removed = await api(`/clients/${lectorClient.id}/tags/${tag.id}`, { method: 'DELETE', cookie: lector.cookie });
    expect(removed.status).toBe(200);
    expect(ClientTagsResponseSchema.parse(await removed.json()).etiquetas).toEqual([]);

    const foreign = await api(`/clients/${CLIENT_SEED.HELVETIA}/tags/${tag.id}`, { method: 'POST', cookie: lector.cookie });
    expect(await expectForbiddenAudited(foreign, lector.id)).toMatchObject({ clienteId: CLIENT_SEED.HELVETIA });

    // Renombrar a reservado → 422; borrar la etiqueta solo elimina vínculos, nunca toca estados.
    await expectError(await api(`/tags/${tag.id}`, { method: 'PATCH', cookie: adminCookie, body: { nombre: 'Incobrable' } }), 422);
    await api(`/clients/${lectorClient.id}/tags/${tag.id}`, { method: 'POST', cookie: lector.cookie });
    const deleted = await api(`/tags/${tag.id}`, { method: 'DELETE', cookie: adminCookie });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ id: tag.id, clientesDesvinculados: 1 });
    const after = await getClient(lector.cookie, lectorClient.id);
    expect(after.etiquetas).toEqual([]);
    expect(after.estado).toBe('PENDIENTE_VALIDACION');
    await expectError(await api(`/tags/${tag.id}`, { method: 'DELETE', cookie: adminCookie }), 404);
  });
});
