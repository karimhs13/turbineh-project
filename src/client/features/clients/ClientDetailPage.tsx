import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ClientDetail } from '../../../shared/schemas/clients';
import type { ClientContactLink } from '../../../shared/schemas/contacts';
import type { TagPublic, TagRef } from '../../../shared/schemas/tags';
import { toClientError, type ApiClientError } from '../../api/client';
import { assignTag, deactivateLink, getClient, listTags, removeTag, setFavorite, updateLink } from '../../api/clients';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, formatUtcInstant, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { ChangeStateModal, ReassignModal } from './ClientModals';
import { AddContactModal, EditLinkModal, EditPersonaModal, PersonaStatusModal } from './ContactModals';
import { ClientStateBadge, DelegatedBadge, FavoriteButton, IDIOMA_LABELS, ROL_CONTACTO_LABELS, TagPill } from './clientUi';
import ClientSubscriptionsCard from '../subscriptions/ClientSubscriptionsCard';
import ClientBillingCard from '../billing/ClientBillingCard';
import ClientCostCentersCard from '../billing/ClientCostCentersCard';
import AttachmentsCard from '../documents/AttachmentsCard';
import GdprRequestModal from '../governance/GdprRequestModal';
import CommentsPanel from '../operations/CommentsPanel';

type ActiveModal =
  | { kind: 'state' }
  | { kind: 'assign' }
  | { kind: 'addContact' }
  | { kind: 'editLink'; link: ClientContactLink }
  | { kind: 'editPersona'; link: ClientContactLink }
  | { kind: 'personaStatus'; link: ClientContactLink }
  | { kind: 'gdpr' }
  | null;

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 break-words text-slate-900">{children ?? <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2">
      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
        {ok ? '✓' : '✕'}
      </span>
      <span>
        <span className="font-medium text-slate-900">{label}</span>
        <span className="sr-only">{ok ? ': correcto' : ': pendiente'}</span>
        {detail !== undefined && <span className="block text-xs text-slate-500">{detail}</span>}
      </span>
    </li>
  );
}

/** Ficha de cliente (FR-02, FR-32, FR-45, FR-82): estado, preparación para facturar, cartera, etiquetas y contactos N:M. */
export default function ClientDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canUpdate = hasPermission('clients.update');
  const canUpdateAll = hasPermission('clients.update_all');
  const canAssign = hasPermission('clients.assign');
  const canTag = hasPermission('clients.tags.assign');
  const canContacts = hasPermission('clients.contacts.manage');
  const canSeeSubscriptions = hasPermission('subscriptions.read');
  const canSeeInvoices = hasPermission('invoices.read');
  const canRequestGdpr = hasPermission('gdpr.request');
  const canManageGdpr = hasPermission('gdpr.manage');

  const [client, setClient] = useState<ClientDetail | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [allTags, setAllTags] = useState<TagPublic[]>([]);
  const [tagToAdd, setTagToAdd] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setClient(await getClient(id));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [id]);

  useEffect(() => {
    void load();
    listTags()
      .then(setAllTags)
      .catch(() => setAllTags([]));
  }, [load]);

  if (error !== null) {
    return (
      <div className="space-y-4">
        <Link to="/clientes" className="text-sm text-brand-700 hover:underline">
          ← Volver al directorio
        </Link>
        <Alert
          tone="error"
          title={error.status === 403 ? 'Sin acceso a este cliente' : error.status === 404 ? 'Cliente no encontrado' : 'No se pudo cargar la ficha'}
          requestId={error.requestId}
          action={error.status >= 500 || error.status === 0 ? <Button variant="secondary" onClick={() => void load()}>Reintentar</Button> : undefined}
        >
          {error.message}
        </Alert>
      </div>
    );
  }
  if (client === null) return <TableSkeleton rows={8} />;

  const setTags = (etiquetas: TagRef[]) => setClient((c) => (c === null ? c : { ...c, etiquetas }));

  const toggleFavorite = async () => {
    const next = !client.favorito;
    setBusy('favorite');
    try {
      await setFavorite(client.id, next);
      setClient((c) => (c === null ? c : { ...c, favorito: next }));
      toast.show(next ? 'Cliente añadido a favoritos.' : 'Cliente quitado de favoritos.', {
        onUndo: async () => {
          await setFavorite(client.id, !next);
          setClient((c) => (c === null ? c : { ...c, favorito: !next }));
        },
      });
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const onAddTag = async () => {
    if (tagToAdd === '') return;
    setBusy('tag');
    try {
      const tagId = tagToAdd;
      setTags(await assignTag(client.id, tagId));
      setTagToAdd('');
      toast.show('Etiqueta asignada.', { onUndo: async () => setTags(await removeTag(client.id, tagId)) });
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const onRemoveTag = async (tag: TagRef) => {
    setBusy('tag');
    try {
      setTags(await removeTag(client.id, tag.id));
      toast.show(`Etiqueta «${tag.nombre}» quitada.`, { onUndo: async () => setTags(await assignTag(client.id, tag.id)) });
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const activeBilling = client.contactos.filter((c) => c.rol === 'FACTURACION' && c.activo && c.personaActiva);
  /** RB-05 en UI: explica el bloqueo antes de llamar al servidor (que es quien decide). */
  const isOnlyBilling = (link: ClientContactLink) =>
    client.estado === 'ACTIVO' && activeBilling.length === 1 && activeBilling[0]?.linkId === link.linkId;

  const onDeactivateLink = async (link: ClientContactLink) => {
    setBusy(link.linkId);
    try {
      await deactivateLink(client.id, link.linkId);
      await load();
      toast.show(`Vínculo con ${link.nombre} desactivado.`, {
        onUndo: async () => {
          await updateLink(client.id, link.linkId, { activo: true });
          await load();
        },
      });
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error', durationMs: 7000 });
    } finally {
      setBusy(null);
    }
  };

  const onReactivateLink = async (link: ClientContactLink) => {
    setBusy(link.linkId);
    try {
      await updateLink(client.id, link.linkId, { activo: true });
      await load();
      toast.show(`Vínculo con ${link.nombre} reactivado.`);
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const afterModal = async (message: string) => {
    setModal(null);
    await load();
    toast.show(message);
  };

  const visibleContacts = client.contactos.filter((c) => showInactive || c.activo);
  const inactiveCount = client.contactos.filter((c) => !c.activo).length;
  const availableTags = allTags.filter((t) => !client.etiquetas.some((e) => e.id === t.id));
  const readiness = client.billingReadiness;

  return (
    <div className="space-y-6">
      <Link to="/clientes" className="text-sm text-brand-700 hover:underline">
        ← Volver al directorio
      </Link>

      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FavoriteButton active={client.favorito} label={client.comercial.nombre} disabled={busy === 'favorite'} onToggle={() => void toggleFavorite()} />
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{client.comercial.nombre}</h1>
            <ClientStateBadge estado={client.estado} />
            <DelegatedBadge accesoVia={client.accesoVia} long />
          </div>
          {client.motivoEstado !== null && <p className="mt-1 text-sm text-slate-500">Motivo del estado: {client.motivoEstado}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {canRequestGdpr && (
            <Button variant="secondary" onClick={() => setModal({ kind: 'gdpr' })}>
              Solicitar supresión RGPD
            </Button>
          )}
          {canManageGdpr && (
            <Link
              to="/configuracion?tab=rgpd"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Bandeja RGPD
            </Link>
          )}
          {canUpdate && (
            <Button variant="secondary" onClick={() => navigate(`/clientes/${client.id}/editar`)}>
              Editar ficha
            </Button>
          )}
          {canUpdate && <Button onClick={() => setModal({ kind: 'state' })}>Cambiar estado</Button>}
        </div>
      </header>

      <section aria-label="Preparación para facturar" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Preparación para facturar</h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
              readiness.puedeFacturarRecurrente ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'
            }`}
          >
            {readiness.puedeFacturarRecurrente ? 'Lista para facturación recurrente' : readiness.puedeActivarse ? 'Lista para activar' : 'Datos pendientes'}
          </span>
        </div>
        <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Check ok={readiness.fiscalCompleto} label="Datos fiscales completos" />
          <Check
            ok={readiness.tieneContactoFacturacionActivo}
            label="Contacto de facturación activo"
            detail={`${readiness.contactosFacturacionActivosCount} activo(s)`}
          />
          <Check ok={readiness.tieneEmailUtilizable} label="Canal email" detail={readiness.tieneEmailUtilizable ? 'Correo utilizable' : 'Sin correo utilizable'} />
          <Check
            ok={readiness.tieneWhatsAppUtilizable}
            label="Canal WhatsApp"
            detail={readiness.tieneWhatsAppUtilizable ? 'Teléfono válido + consentimiento' : 'Sin teléfono válido con consentimiento (no bloquea)'}
          />
        </ul>
        {(readiness.bloqueos.length > 0 || readiness.advertencias.length > 0) && (
          <div className="mt-3 space-y-1 text-sm">
            {readiness.bloqueos.map((b) => (
              <p key={b} className="text-red-700">
                • {b}
              </p>
            ))}
            {readiness.advertencias.map((a) => (
              <p key={a} className="text-amber-700">
                ⚠ {a}
              </p>
            ))}
          </div>
        )}
      </section>

      {canSeeSubscriptions && <ClientSubscriptionsCard clienteId={client.id} estadoCliente={client.estado} />}

      {canSeeInvoices && <ClientBillingCard clienteId={client.id} />}
      <ClientCostCentersCard clienteId={client.id} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Datos comerciales">
          <dl className="divide-y divide-slate-100">
            <Row label="Nombre comercial">{client.comercial.nombre}</Row>
            <Row label="Sector">{client.comercial.sector}</Row>
            <Row label="Ubicación">
              {client.comercial.ciudad}
              {client.comercial.provinciaEstado ? `, ${client.comercial.provinciaEstado}` : ''} ({client.comercial.paisComercial})
            </Row>
            <Row label="Web">
              {client.comercial.web ? (
                <a href={client.comercial.web} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">
                  {client.comercial.web}
                </a>
              ) : null}
            </Row>
            <Row label="Notas">{client.comercial.notasComerciales}</Row>
          </dl>
        </Card>

        <Card title="Datos fiscales">
          {client.fiscal === null ? (
            <p className="text-sm text-red-700">Sin datos fiscales registrados.</p>
          ) : (
            <dl className="divide-y divide-slate-100">
              <Row label="ID fiscal">
                <span className="font-mono">{client.fiscal.idFiscal}</span>
              </Row>
              <Row label="Razón social">{client.fiscal.razonSocial}</Row>
              <Row label="Dirección">
                {client.fiscal.direccionFiscal}
                {client.fiscal.codigoPostal ? `, ${client.fiscal.codigoPostal}` : ''} {client.fiscal.ciudadFiscal} ({client.fiscal.pais})
              </Row>
              <Row label="Divisa">{client.fiscal.divisa}</Row>
              <Row label="Pago">{client.fiscal.condicionesPagoDias === null ? 'Condiciones generales' : `${client.fiscal.condicionesPagoDias} días`}</Row>
            </dl>
          )}
        </Card>

        <Card
          title="Cartera asignada"
          action={
            canAssign ? (
              <Button variant="secondary" onClick={() => setModal({ kind: 'assign' })} className="px-3 py-1.5 text-xs">
                Reasignar cartera
              </Button>
            ) : undefined
          }
        >
          {client.asignacion === null ? (
            <p className="text-sm text-slate-500">Sin responsable asignado.</p>
          ) : (
            <dl className="divide-y divide-slate-100">
              <Row label="Responsable">
                {client.asignacion.usuario.nombre} <span className="text-xs text-slate-500">({client.asignacion.usuario.email})</span>
              </Row>
              <Row label="Desde">{formatUtcInstant(client.asignacion.fechaAsignacion).local}</Row>
              <Row label="Motivo">{client.asignacion.motivo}</Row>
            </dl>
          )}
        </Card>

        <Card title="Etiquetas operativas">
          <p className="mb-2 text-xs text-slate-500">Clasificación libre, independiente del estado del cliente.</p>
          <div className="flex flex-wrap gap-1.5">
            {client.etiquetas.length === 0 && <span className="text-sm text-slate-400">Sin etiquetas.</span>}
            {client.etiquetas.map((t) => (
              <TagPill key={t.id} tag={t} {...(canTag ? { onRemove: () => void onRemoveTag(t) } : {})} removeDisabled={busy === 'tag'} />
            ))}
          </div>
          {canTag && availableTags.length > 0 && (
            <div className="mt-3 flex gap-2">
              <select value={tagToAdd} onChange={(e) => setTagToAdd(e.target.value)} aria-label="Etiqueta a asignar" className={INPUT_CLASS}>
                <option value="">Añadir etiqueta…</option>
                {availableTags.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.nombre}
                  </option>
                ))}
              </select>
              <Button variant="secondary" onClick={() => void onAddTag()} disabled={tagToAdd === ''} busy={busy === 'tag'}>
                Asignar
              </Button>
            </div>
          )}
        </Card>
      </div>

      <section aria-label="Contactos" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Contactos</h2>
            <p className="text-xs text-slate-500">Una persona puede representar a varias empresas con rol e idioma distintos.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {inactiveCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Mostrar inactivos ({inactiveCount})
              </label>
            )}
            {canContacts && <Button onClick={() => setModal({ kind: 'addContact' })}>Añadir contacto</Button>}
          </div>
        </div>

        {visibleContacts.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
            Este cliente no tiene contactos {showInactive ? '' : 'activos '}vinculados.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {visibleContacts.map((link) => {
              const onlyBilling = isOnlyBilling(link);
              return (
                <li key={link.linkId} className={`rounded-lg border p-3 ${link.activo && link.personaActiva ? 'border-slate-200' : 'border-dashed border-slate-300 bg-slate-50'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {link.nombre}
                        {!link.personaActiva && <span className="ml-2 text-xs font-semibold text-red-700">Persona desactivada</span>}
                        {!link.activo && <span className="ml-2 text-xs font-semibold text-slate-500">Vínculo inactivo</span>}
                      </p>
                      <p className="truncate text-xs text-slate-600">{link.email}</p>
                      <p className="text-xs text-slate-600">
                        {link.telefono ?? 'Sin teléfono'}{' '}
                        {link.telefono !== null && (
                          <span className={link.telefonoValido ? 'text-emerald-700' : 'text-amber-700'}>
                            ({link.telefonoValido ? 'formato internacional válido' : 'formato no válido para WhatsApp'})
                          </span>
                        )}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{ROL_CONTACTO_LABELS[link.rol]}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    Idioma: {IDIOMA_LABELS[link.idioma]} · WhatsApp:{' '}
                    {link.consentimientoWhatsApp
                      ? `consentimiento desde ${link.fechaConsentimiento ? formatUtcInstant(link.fechaConsentimiento).utc : '—'}`
                      : 'sin consentimiento'}
                  </p>
                  {onlyBilling && link.activo && (
                    <p className="mt-2 text-xs text-amber-700">Único contacto de facturación activo: no se puede desactivar mientras el cliente esté ACTIVO.</p>
                  )}
                  {!link.editableGlobalmente && (
                    <p className="mt-2 text-xs text-slate-500">Compartido con empresas de otra cartera: solo Administración puede editar sus datos globales.</p>
                  )}
                  {canContacts && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => setModal({ kind: 'editLink', link })} className="px-3 py-1.5 text-xs">
                        Editar vínculo / WhatsApp
                      </Button>
                      {link.activo ? (
                        <Button
                          variant="secondary"
                          onClick={() => void onDeactivateLink(link)}
                          busy={busy === link.linkId}
                          disabled={onlyBilling}
                          title={onlyBilling ? 'Añada otro contacto de facturación antes de desactivar este.' : undefined}
                          className="px-3 py-1.5 text-xs text-red-700"
                        >
                          Desactivar vínculo
                        </Button>
                      ) : (
                        <Button variant="secondary" onClick={() => void onReactivateLink(link)} busy={busy === link.linkId} className="px-3 py-1.5 text-xs text-emerald-700">
                          Reactivar vínculo
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        onClick={() => setModal({ kind: 'editPersona', link })}
                        disabled={!link.editableGlobalmente}
                        className="px-3 py-1.5 text-xs"
                      >
                        Editar persona
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => setModal({ kind: 'personaStatus', link })}
                        disabled={!link.editableGlobalmente}
                        className={`px-3 py-1.5 text-xs ${link.personaActiva ? 'text-red-700' : 'text-emerald-700'}`}
                      >
                        {link.personaActiva ? 'Desactivar persona' : 'Reactivar persona'}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <AttachmentsCard resource="clients" entityId={client.id} title="Documentos adjuntos del cliente" />

      <CommentsPanel entidadTipo="CLIENTE" entidadId={client.id} title="Comentarios internos del cliente" />

      <p className="text-xs text-slate-400">
        Versión {client.version} · Actualizado {formatUtcInstant(client.updatedAt).local}
      </p>

      {modal?.kind === 'state' && (
        <ChangeStateModal
          client={client}
          canUpdateAll={canUpdateAll}
          onClose={() => setModal(null)}
          onDone={(updated) => {
            setClient(updated);
            setModal(null);
            toast.show('Estado del cliente actualizado.');
          }}
          onReload={() => {
            setModal(null);
            void load();
          }}
        />
      )}
      {modal?.kind === 'assign' && (
        <ReassignModal
          client={client}
          onClose={() => setModal(null)}
          onDone={(updated) => {
            setClient(updated);
            setModal(null);
            toast.show('Cartera reasignada.');
          }}
          onReload={() => {
            setModal(null);
            void load();
          }}
        />
      )}
      {modal?.kind === 'addContact' && (
        <AddContactModal clientId={client.id} onClose={() => setModal(null)} onDone={(link) => void afterModal(`${link.nombre} vinculado al cliente.`)} />
      )}
      {modal?.kind === 'editLink' && (
        <EditLinkModal clientId={client.id} link={modal.link} onClose={() => setModal(null)} onDone={() => void afterModal('Vínculo actualizado.')} />
      )}
      {modal?.kind === 'editPersona' && (
        <EditPersonaModal link={modal.link} onClose={() => setModal(null)} onDone={() => void afterModal('Datos de la persona actualizados.')} />
      )}
      {modal?.kind === 'personaStatus' && (
        <PersonaStatusModal
          link={modal.link}
          onClose={() => setModal(null)}
          onDone={() => void afterModal(modal.link.personaActiva ? 'Persona desactivada.' : 'Persona reactivada.')}
        />
      )}
      {modal?.kind === 'gdpr' && (
        <GdprRequestModal
          open
          defaultClienteId={client.id}
          defaultClienteNombre={client.comercial.nombre}
          contacts={client.contactos}
          onClose={() => setModal(null)}
          onCreated={() => void afterModal('Solicitud de supresión RGPD registrada para revisión administrativa.')}
        />
      )}
    </div>
  );
}
