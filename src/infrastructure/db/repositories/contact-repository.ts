import { and, asc, count, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type {
  AccessScopeFilter,
  ContactChanges,
  ContactListFilter,
  ContactRecord,
  IContactRepository,
  LinkChanges,
  LinkRecord,
  LinkWithPersona,
  PersonaBillingImpact,
} from '../../../application/clients/ports';
import type { AppDatabase } from '../client';
import { asignacionesClientes, clientes, clientesContactos, personasContacto } from '../schema';
import { clientScopeCondition, isUniqueViolation, likePattern, toBool, toInt } from './scope-sql';

type PersonaRow = typeof personasContacto.$inferSelect;
type LinkRow = typeof clientesContactos.$inferSelect;

function toContact(row: PersonaRow): ContactRecord {
  return {
    id: row.id,
    nombre: row.nombre,
    email: row.email,
    telefono: row.telefono,
    telefonoValido: toBool(row.telefonoValido),
    activo: toBool(row.activo),
    fechaAnonimizacion: row.fechaAnonimizacion,
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toLink(row: LinkRow): LinkRecord {
  return {
    id: row.id,
    clienteId: row.clienteId,
    personaContactoId: row.personaContactoId,
    rol: row.rol,
    idioma: row.idioma,
    activo: toBool(row.activo),
    consentimientoWhatsApp: toBool(row.consentimientoWhatsapp),
    fechaConsentimiento: row.fechaConsentimiento,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function personaValues(contact: ContactRecord) {
  return {
    id: contact.id,
    nombre: contact.nombre,
    email: contact.email,
    telefono: contact.telefono,
    telefonoValido: toInt(contact.telefonoValido),
    activo: toInt(contact.activo),
    fechaAnonimizacion: contact.fechaAnonimizacion,
    creadoPorUsuarioId: contact.creadoPorUsuarioId,
    version: contact.version,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
  };
}

function linkValues(link: LinkRecord) {
  return {
    id: link.id,
    clienteId: link.clienteId,
    personaContactoId: link.personaContactoId,
    rol: link.rol,
    idioma: link.idioma,
    activo: toInt(link.activo),
    consentimientoWhatsapp: toInt(link.consentimientoWhatsApp),
    fechaConsentimiento: link.fechaConsentimiento,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  };
}

/** Contacto de facturación activo (RB-05): vínculo FACTURACION activo + persona activa. */
const ACTIVE_BILLING_COUNT_SQL = (clienteColumn: SQL) => sql<number>`(
  SELECT COUNT(*) FROM clientes_contactos bx
  INNER JOIN personas_contacto bp ON bp.id = bx.persona_contacto_id
  WHERE bx.cliente_id = ${clienteColumn} AND bx.rol = 'FACTURACION' AND bx.activo = 1 AND bp.activo = 1
)`;

/** Repositorio D1 de `personas_contacto` y del vínculo N:M `clientes_contactos` (sin borrado físico). */
export class ContactRepository implements IContactRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<ContactRecord | null> {
    const row = await this.db.select().from(personasContacto).where(eq(personasContacto.id, id)).get();
    return row ? toContact(row) : null;
  }

  async findByEmail(email: string): Promise<ContactRecord | null> {
    const row = await this.db.select().from(personasContacto).where(eq(personasContacto.email, email.trim().toLowerCase())).get();
    return row ? toContact(row) : null;
  }

  async list(filter: ContactListFilter, scope: AccessScopeFilter): Promise<{ items: ContactRecord[]; total: number }> {
    const conditions: SQL[] = [];
    if (scope.mode === 'SCOPED') {
      const linkedInScope = clientScopeCondition(scope, sql`sc.cliente_id`);
      const visible = or(
        eq(personasContacto.creadoPorUsuarioId, scope.userId),
        sql`EXISTS (SELECT 1 FROM clientes_contactos sc WHERE sc.persona_contacto_id = ${personasContacto.id} AND ${linkedInScope})`,
      );
      if (visible) conditions.push(visible);
    }
    if (filter.search !== undefined && filter.search.length > 0) {
      const pattern = likePattern(filter.search);
      const search = or(
        sql`lower(${personasContacto.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`${personasContacto.email} LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    if (filter.activo !== undefined) conditions.push(eq(personasContacto.activo, toInt(filter.activo)));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totals] = await this.db.batch([
      this.db
        .select()
        .from(personasContacto)
        .where(where)
        .orderBy(asc(sql`lower(${personasContacto.nombre})`), asc(personasContacto.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(personasContacto).where(where),
    ]);
    return { items: rows.map(toContact), total: totals[0]?.total ?? 0 };
  }

  async insert(contact: ContactRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_EMAIL' }> {
    try {
      await this.db.insert(personasContacto).values(personaValues(contact)).run();
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_EMAIL' };
      throw error;
    }
  }

  async update(id: string, expectedVersion: number, changes: ContactChanges, now: string): Promise<ContactRecord | null | 'DUPLICATE_EMAIL'> {
    try {
      const row = await this.db
        .update(personasContacto)
        .set({
          ...(changes.nombre === undefined ? {} : { nombre: changes.nombre }),
          ...(changes.email === undefined ? {} : { email: changes.email }),
          ...(changes.telefono === undefined ? {} : { telefono: changes.telefono }),
          ...(changes.telefonoValido === undefined ? {} : { telefonoValido: toInt(changes.telefonoValido) }),
          version: sql`${personasContacto.version} + 1`,
          updatedAt: now,
        })
        .where(and(eq(personasContacto.id, id), eq(personasContacto.version, expectedVersion)))
        .returning()
        .get();
      return row ? toContact(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) return 'DUPLICATE_EMAIL';
      throw error;
    }
  }

  async setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<ContactRecord | null> {
    const row = await this.db
      .update(personasContacto)
      .set({ activo: toInt(activo), version: sql`${personasContacto.version} + 1`, updatedAt: now })
      .where(and(eq(personasContacto.id, id), eq(personasContacto.version, expectedVersion)))
      .returning()
      .get();
    return row ? toContact(row) : null;
  }

  async listLinksForClient(clienteId: string): Promise<LinkWithPersona[]> {
    const rows = await this.db
      .select({ link: clientesContactos, persona: personasContacto })
      .from(clientesContactos)
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(eq(clientesContactos.clienteId, clienteId))
      .orderBy(asc(sql`lower(${personasContacto.nombre})`), asc(clientesContactos.id));
    return rows.map((r) => ({ ...toLink(r.link), persona: toContact(r.persona) }));
  }

  async findLink(linkId: string): Promise<LinkWithPersona | null> {
    const row = await this.db
      .select({ link: clientesContactos, persona: personasContacto })
      .from(clientesContactos)
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(eq(clientesContactos.id, linkId))
      .get();
    return row ? { ...toLink(row.link), persona: toContact(row.persona) } : null;
  }

  async findLinkByPair(clienteId: string, personaContactoId: string): Promise<LinkRecord | null> {
    const row = await this.db
      .select()
      .from(clientesContactos)
      .where(and(eq(clientesContactos.clienteId, clienteId), eq(clientesContactos.personaContactoId, personaContactoId)))
      .get();
    return row ? toLink(row) : null;
  }

  async insertLink(link: LinkRecord): Promise<void> {
    await this.db.insert(clientesContactos).values(linkValues(link)).run();
  }

  async insertContactWithLink(contact: ContactRecord, link: LinkRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_EMAIL' }> {
    try {
      await this.db.batch([this.db.insert(personasContacto).values(personaValues(contact)), this.db.insert(clientesContactos).values(linkValues(link))]);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_EMAIL' };
      throw error;
    }
  }

  async updateLink(linkId: string, changes: LinkChanges, now: string): Promise<LinkRecord | null> {
    const row = await this.db
      .update(clientesContactos)
      .set({
        ...(changes.rol === undefined ? {} : { rol: changes.rol }),
        ...(changes.idioma === undefined ? {} : { idioma: changes.idioma }),
        ...(changes.activo === undefined ? {} : { activo: toInt(changes.activo) }),
        ...(changes.consentimientoWhatsApp === undefined ? {} : { consentimientoWhatsapp: toInt(changes.consentimientoWhatsApp) }),
        ...(changes.fechaConsentimiento === undefined ? {} : { fechaConsentimiento: changes.fechaConsentimiento }),
        updatedAt: now,
      })
      .where(eq(clientesContactos.id, linkId))
      .returning()
      .get();
    return row ? toLink(row) : null;
  }

  async countActiveBillingContacts(clienteId: string): Promise<number> {
    const row = await this.db
      .select({ total: count() })
      .from(clientesContactos)
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(
        and(
          eq(clientesContactos.clienteId, clienteId),
          eq(clientesContactos.rol, 'FACTURACION'),
          eq(clientesContactos.activo, 1),
          eq(personasContacto.activo, 1),
        ),
      )
      .get();
    return row?.total ?? 0;
  }

  async billingImpactForPersona(personaContactoId: string): Promise<PersonaBillingImpact[]> {
    const rows = await this.db
      .select({
        clienteId: clientesContactos.clienteId,
        estadoCliente: clientes.estado,
        activeBillingCount: ACTIVE_BILLING_COUNT_SQL(sql`${clientesContactos.clienteId}`),
      })
      .from(clientesContactos)
      .innerJoin(clientes, eq(clientes.id, clientesContactos.clienteId))
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(
        and(
          eq(clientesContactos.personaContactoId, personaContactoId),
          eq(clientesContactos.rol, 'FACTURACION'),
          eq(clientesContactos.activo, 1),
          eq(personasContacto.activo, 1),
        ),
      );
    return rows.map((r) => ({ clienteId: r.clienteId, estadoCliente: r.estadoCliente, activeBillingCount: Number(r.activeBillingCount) }));
  }

  async linkedClientsForPersonas(
    personaIds: readonly string[],
  ): Promise<Array<{ personaContactoId: string; clienteId: string; assignedUserId: string | null }>> {
    if (personaIds.length === 0) return [];
    const rows = await this.db
      .select({
        personaContactoId: clientesContactos.personaContactoId,
        clienteId: clientesContactos.clienteId,
        assignedUserId: asignacionesClientes.usuarioId,
      })
      .from(clientesContactos)
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientesContactos.clienteId))
      .where(inArray(clientesContactos.personaContactoId, [...new Set(personaIds)]));
    return rows.map((r) => ({ ...r, assignedUserId: r.assignedUserId ?? null }));
  }
}
