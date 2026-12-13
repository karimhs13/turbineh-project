import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { DeliveryDetail } from '../../../shared/schemas/communications';
import type {
  CanalEnvio,
  CodigoPlantilla,
  TemplateDetail,
  TemplatePreviewResponse,
  TemplatePublic,
  TipoPlantilla,
} from '../../../shared/schemas/templates';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  createTemplate,
  getTemplate,
  listTemplates,
  previewTemplate,
  restoreTemplateVersion,
  testSendTemplate,
  updateTemplate,
} from '../../api/communications';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, formatUtcInstant, INPUT_CLASS, Modal, TableSkeleton } from '../../components/ui';
import {
  ChannelBadge,
  CODIGO_PLANTILLA_LABELS,
  CommunicationsSubNav,
  DeliveryStatusBadge,
  TIPO_PLANTILLA_LABELS,
} from './communicationsUi';

const IDIOMAS: readonly { value: 'es' | 'en' | 'fr' | 'de' | 'pt' | 'it'; label: string }[] = [
  { value: 'es', label: 'Español (es)' },
  { value: 'en', label: 'Inglés (en)' },
  { value: 'fr', label: 'Francés (fr)' },
  { value: 'de', label: 'Alemán (de)' },
  { value: 'pt', label: 'Portugués (pt)' },
  { value: 'it', label: 'Italiano (it)' },
];

/**
 * Gestión de plantillas parametrizables de notificación, historial inmutable de versiones,
 * previsualización con variables y envío de pruebas simuladas (FR-79, FR-80, RB-32).
 */
export default function TemplatesPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('templates.manage');

  const [canalFilter, setCanalFilter] = useState('');
  const [idiomaFilter, setIdiomaFilter] = useState('');
  const [codigoFilter, setCodigoFilter] = useState('');

  const [items, setItems] = useState<TemplatePublic[]>([]);
  const [allowedVars, setAllowedVars] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Estado del editor (preserva el texto en caso de error de validación NFR-49).
  const [nombre, setNombre] = useState('');
  const [asunto, setAsunto] = useState('');
  const [contenido, setContenido] = useState('');
  const [activa, setActiva] = useState(true);
  const [motivoCambio, setMotivoCambio] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<ApiClientError | null>(null);

  // Previsualización en vivo
  const [previewInvoiceId, setPreviewInvoiceId] = useState('');
  const [previewResult, setPreviewResult] = useState<TemplatePreviewResponse['preview'] | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<ApiClientError | null>(null);

  // Modales: nueva plantilla, envío de prueba, restaurar versión
  const [createOpen, setCreateOpen] = useState(false);
  const [testSendOpen, setTestSendOpen] = useState(false);
  const [restoreVersionNum, setRestoreVersionNum] = useState<number | null>(null);

  const loadList = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listTemplates(
          {
            canal: canalFilter || undefined,
            idioma: idiomaFilter || undefined,
            codigo: codigoFilter || undefined,
          },
          signal,
        );
        setItems(res.items);
        setAllowedVars(res.variablesPermitidas);
        setSelectedId((prev) => (prev && res.items.some((i) => i.id === prev) ? prev : (res.items[0]?.id ?? null)));
      } catch (caught) {
        if (!signal?.aborted) setError(toClientError(caught));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [canalFilter, codigoFilter, idiomaFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  const loadDetail = useCallback(async (id: string, signal?: AbortSignal) => {
    setDetailLoading(true);
    setSaveError(null);
    setPreviewError(null);
    setPreviewResult(null);
    try {
      const loaded = await getTemplate(id, signal);
      setDetail(loaded);
      setNombre(loaded.nombre);
      setAsunto(loaded.asunto ?? '');
      setContenido(loaded.contenido);
      setActiva(loaded.activa);
      setMotivoCambio('');
    } catch (caught) {
      if (!signal?.aborted) setSaveError(toClientError(caught));
    } finally {
      if (!signal?.aborted) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      return undefined;
    }
    const controller = new AbortController();
    void loadDetail(selectedId, controller.signal);
    return () => controller.abort();
  }, [loadDetail, selectedId]);

  const insertVariable = (varName: string) => {
    if (!canManage) return;
    setContenido((prev) => `${prev}{{${varName}}}`);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !canManage || saveBusy) return;
    setSaveBusy(true);
    setSaveError(null);
    try {
      const updated = await updateTemplate(detail.id, {
        nombre: nombre.trim(),
        ...(detail.canal === 'EMAIL' ? { asunto: asunto.trim() } : {}),
        contenido: contenido.trim(),
        activa,
        ...(motivoCambio.trim().length > 0 ? { motivoCambio: motivoCambio.trim() } : {}),
        version: detail.version,
      });
      setDetail(updated);
      setNombre(updated.nombre);
      setAsunto(updated.asunto ?? '');
      setContenido(updated.contenido);
      setActiva(updated.activa);
      setMotivoCambio('');
      toast.show(`Plantilla guardada (v${updated.versionActual}).`);
      void loadList();
    } catch (caught) {
      // NFR-49: conserva intacto el contenido editado al mostrar errores de validación inline.
      setSaveError(toClientError(caught));
    } finally {
      setSaveBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!detail || previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const res = await previewTemplate(detail.id, {
        ...(previewInvoiceId.trim().length > 0 ? { facturaId: previewInvoiceId.trim() } : {}),
        ...(canManage ? { asuntoDraft: detail.canal === 'EMAIL' ? asunto : null, contenidoDraft: contenido } : {}),
      });
      setPreviewResult(res);
    } catch (caught) {
      setPreviewError(toClientError(caught));
    } finally {
      setPreviewBusy(false);
    }
  };

  const contentDirty =
    detail !== null &&
    ((detail.canal === 'EMAIL' && asunto !== (detail.asunto ?? '')) || contenido !== detail.contenido);

  return (
    <div className="space-y-6">
      <CommunicationsSubNav active="templates" />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Plantillas de notificación</h1>
          <p className="mt-1 text-sm text-slate-600">
            Textos parametrizables por canal e idioma con validación estricta de variables, historial de versiones y pruebas simuladas (FR-79, FR-80).
          </p>
        </div>
        {canManage && <Button onClick={() => setCreateOpen(true)}>Nueva plantilla</Button>}
      </header>

      <section aria-label="Filtros de plantillas" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <select aria-label="Filtrar por código" value={codigoFilter} onChange={(e) => setCodigoFilter(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todos los códigos</option>
          {Object.entries(CODIGO_PLANTILLA_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Filtrar por canal" value={canalFilter} onChange={(e) => setCanalFilter(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todos los canales</option>
          <option value="EMAIL">Email</option>
          <option value="WHATSAPP">WhatsApp</option>
        </select>
        <select aria-label="Filtrar por idioma" value={idiomaFilter} onChange={(e) => setIdiomaFilter(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todos los idiomas</option>
          {IDIOMAS.map((i) => (
            <option key={i.value} value={i.value}>
              {i.label}
            </option>
          ))}
        </select>
      </section>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void loadList()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}

      {loading && items.length === 0 ? (
        <TableSkeleton rows={6} />
      ) : items.length === 0 ? (
        <EmptyState title="No hay plantillas para los filtros seleccionados" description="Ajuste los filtros o cree una plantilla nueva." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Listado lateral */}
          <aside className="space-y-2 lg:col-span-4">
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              {items.map((tpl) => {
                const selected = tpl.id === selectedId;
                return (
                  <li key={tpl.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(tpl.id)}
                      className={[
                        'w-full px-4 py-3 text-left transition-colors',
                        selected ? 'bg-brand-50/70' : 'hover:bg-slate-50',
                      ].join(' ')}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{tpl.nombre}</span>
                        <span className="font-mono text-xs text-slate-500">v{tpl.versionActual}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <ChannelBadge canal={tpl.canal} />
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium uppercase text-slate-700">{tpl.idioma}</span>
                        <span className="text-xs text-slate-500">{TIPO_PLANTILLA_LABELS[tpl.tipo]}</span>
                        {!tpl.activa && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Inactiva</span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Detalle y editor */}
          <div className="space-y-6 lg:col-span-8">
            {detailLoading || detail === null ? (
              <TableSkeleton rows={5} />
            ) : (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-slate-900">{detail.nombre}</h2>
                        <ChannelBadge canal={detail.canal} />
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">{detail.idioma}</span>
                        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-brand-700">
                          v{detail.versionActual}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-slate-500">{detail.codigo}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => void handlePreview()} busy={previewBusy} busyLabel="Renderizando…">
                        Previsualizar
                      </Button>
                      {canManage && (
                        <Button variant="secondary" onClick={() => setTestSendOpen(true)}>
                          Enviar prueba
                        </Button>
                      )}
                    </div>
                  </div>

                  {saveError !== null && (
                    <div className="mb-4">
                      <Alert
                        tone={saveError.code === 'CONFLICT' ? 'warning' : 'error'}
                        title="No se pudo guardar la plantilla"
                        requestId={saveError.requestId}
                        action={
                          saveError.code === 'CONFLICT' ? (
                            <Button variant="secondary" onClick={() => void loadDetail(detail.id)}>
                              Recargar
                            </Button>
                          ) : undefined
                        }
                      >
                        {saveError.message}
                      </Alert>
                    </div>
                  )}

                  <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
                    <Field label="Nombre descriptivo">
                      {(p) => (
                        <input
                          {...p}
                          type="text"
                          value={nombre}
                          disabled={!canManage || saveBusy}
                          onChange={(e) => setNombre(e.target.value)}
                          className={INPUT_CLASS}
                        />
                      )}
                    </Field>

                    {detail.canal === 'EMAIL' && (
                      <Field label="Asunto del correo" hint="Admite variables entre dobles llaves, p. ej. {{facturaNumero}}.">
                        {(p) => (
                          <input
                            {...p}
                            type="text"
                            value={asunto}
                            disabled={!canManage || saveBusy}
                            onChange={(e) => setAsunto(e.target.value)}
                            className={INPUT_CLASS}
                          />
                        )}
                      </Field>
                    )}

                    <Field label="Cuerpo de la plantilla" hint="Nunca se incluyen comentarios internos (RB-32).">
                      {(p) => (
                        <textarea
                          {...p}
                          rows={7}
                          value={contenido}
                          disabled={!canManage || saveBusy}
                          onChange={(e) => setContenido(e.target.value)}
                          className={`${INPUT_CLASS} font-mono text-xs`}
                        />
                      )}
                    </Field>

                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Variables permitidas {canManage ? '(pulse para insertar)' : ''}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {allowedVars.map((v) => (
                          <button
                            key={v}
                            type="button"
                            disabled={!canManage}
                            onClick={() => insertVariable(v)}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700 hover:bg-brand-50 hover:text-brand-800 disabled:cursor-default disabled:hover:bg-slate-50"
                          >
                            {`{{${v}}}`}
                          </button>
                        ))}
                      </div>
                    </div>

                    {canManage && (
                      <>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          <input type="checkbox" checked={activa} disabled={saveBusy} onChange={(e) => setActiva(e.target.checked)} />
                          Plantilla activa para envíos automáticos y manuales
                        </label>

                        <Field
                          label="Motivo del cambio"
                          hint={contentDirty ? 'Obligatorio al modificar asunto o contenido (creará nueva versión inmutable).' : 'Opcional si solo cambia nombre o estado.'}
                        >
                          {(p) => (
                            <input
                              {...p}
                              type="text"
                              value={motivoCambio}
                              disabled={saveBusy}
                              onChange={(e) => setMotivoCambio(e.target.value)}
                              placeholder="Ej.: Aclarar plazo de transferencia y correo de contacto"
                              className={INPUT_CLASS}
                            />
                          )}
                        </Field>

                        <div className="flex justify-end">
                          <Button type="submit" busy={saveBusy} busyLabel="Guardando…">
                            Guardar cambios
                          </Button>
                        </div>
                      </>
                    )}
                  </form>
                </section>

                {/* Previsualización */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Previsualización (FR-79)</h3>
                      <p className="text-xs text-slate-500">Renderiza el borrador actual con datos sintéticos o con el UUID de una factura real de su cartera.</p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        aria-label="UUID de factura opcional"
                        placeholder="UUID factura (opcional)"
                        value={previewInvoiceId}
                        onChange={(e) => setPreviewInvoiceId(e.target.value)}
                        className={`${INPUT_CLASS} sm:w-56`}
                      />
                      <Button variant="secondary" onClick={() => void handlePreview()} busy={previewBusy} busyLabel="…">
                        Renderizar
                      </Button>
                    </div>
                  </div>
                  {previewError !== null && (
                    <Alert tone="error" requestId={previewError.requestId}>
                      {previewError.message}
                    </Alert>
                  )}
                  {previewResult !== null && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
                      <p className="text-xs text-slate-500">
                        Origen: <strong>{previewResult.contextoUsado === 'FACTURA_REAL' ? `Factura real (${previewResult.facturaNumero ?? 'borrador'})` : 'Muestra sintética'}</strong>
                        {' · '}Variables detectadas: {previewResult.variablesDetectadas.length}
                      </p>
                      {previewResult.asuntoRenderizado !== null && (
                        <p className="text-sm font-semibold text-slate-900">Asunto: {previewResult.asuntoRenderizado}</p>
                      )}
                      <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800">{previewResult.contenidoRenderizado}</pre>
                    </div>
                  )}
                </section>

                {/* Historial inmutable de versiones */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                    Historial inmutable de versiones ({detail.versiones.length})
                  </h3>
                  <ul className="divide-y divide-slate-100">
                    {detail.versiones.map((v) => (
                      <li key={v.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-slate-900">v{v.numeroVersion}</span>
                            {v.numeroVersion === detail.versionActual && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                                Actual
                              </span>
                            )}
                            <span className="text-xs text-slate-500">{formatUtcInstant(v.createdAt).local}</span>
                          </div>
                          <p className="text-xs text-slate-700">{v.motivoCambio}</p>
                        </div>
                        {canManage && v.numeroVersion !== detail.versionActual && (
                          <Button variant="secondary" className="px-3 py-1.5 text-xs shrink-0" onClick={() => setRestoreVersionNum(v.numeroVersion)}>
                            Restaurar v{v.numeroVersion}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {createOpen && (
        <CreateTemplateModal
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            setCreateOpen(false);
            toast.show(`Plantilla «${created.nombre}» creada.`);
            setSelectedId(created.id);
            void loadList();
          }}
        />
      )}

      {testSendOpen && detail !== null && (
        <TestSendModal
          template={detail}
          onClose={() => setTestSendOpen(false)}
          onSent={(delivery) => {
            toast.show(`Envío de prueba registrado (${delivery.estado}).`);
          }}
        />
      )}

      {restoreVersionNum !== null && detail !== null && (
        <RestoreVersionModal
          template={detail}
          numeroVersion={restoreVersionNum}
          onClose={() => setRestoreVersionNum(null)}
          onRestored={(updated) => {
            setRestoreVersionNum(null);
            setDetail(updated);
            setAsunto(updated.asunto ?? '');
            setContenido(updated.contenido);
            toast.show(`Versión v${restoreVersionNum} restaurada como v${updated.versionActual}.`);
            void loadList();
          }}
        />
      )}
    </div>
  );
}

function CreateTemplateModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (template: TemplateDetail) => void;
}) {
  const [codigo, setCodigo] = useState<CodigoPlantilla>('FACTURA_EMITIDA');
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState<TipoPlantilla>('CONFIRMACION');
  const [canal, setCanal] = useState<CanalEnvio>('EMAIL');
  const [idioma, setIdioma] = useState<'es' | 'en' | 'fr' | 'de' | 'pt' | 'it'>('fr');
  const [asunto, setAsunto] = useState('Facture {{facturaNumero}} — {{emisorNombre}}');
  const [contenido, setContenido] = useState('Bonjour {{contactoNombre}}, voici la facture {{facturaNumero}} ({{facturaImporteTotal}}).');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createTemplate({
        codigo,
        nombre: nombre.trim(),
        tipo,
        canal,
        idioma,
        asunto: canal === 'EMAIL' ? asunto.trim() : null,
        contenido: contenido.trim(),
        activa: true,
        motivoCambio: 'Creación inicial de plantilla',
      });
      onCreated(created);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Nueva plantilla de notificación"
      description="Cree una variante para un código, canal e idioma concreto (FR-80)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="create-template-form" busy={submitting} busyLabel="Creando…">
            Crear plantilla
          </Button>
        </>
      }
    >
      <form id="create-template-form" onSubmit={(e) => void onSubmit(e)} className="space-y-3">
        {error && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Código">
            {(p) => (
              <select {...p} value={codigo} onChange={(e) => setCodigo(e.target.value as CodigoPlantilla)} className={INPUT_CLASS}>
                {Object.entries(CODIGO_PLANTILLA_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Tipo">
            {(p) => (
              <select {...p} value={tipo} onChange={(e) => setTipo(e.target.value as TipoPlantilla)} className={INPUT_CLASS}>
                {Object.entries(TIPO_PLANTILLA_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Canal">
            {(p) => (
              <select {...p} value={canal} onChange={(e) => setCanal(e.target.value as CanalEnvio)} className={INPUT_CLASS}>
                <option value="EMAIL">Email</option>
                <option value="WHATSAPP">WhatsApp</option>
              </select>
            )}
          </Field>
          <Field label="Idioma">
            {(p) => (
              <select {...p} value={idioma} onChange={(e) => setIdioma(e.target.value as typeof idioma)} className={INPUT_CLASS}>
                {IDIOMAS.map((i) => (
                  <option key={i.value} value={i.value}>
                    {i.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <Field label="Nombre">
          {(p) => <input {...p} type="text" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Factura emitida (FR)" className={INPUT_CLASS} />}
        </Field>
        {canal === 'EMAIL' && (
          <Field label="Asunto">
            {(p) => <input {...p} type="text" required value={asunto} onChange={(e) => setAsunto(e.target.value)} className={INPUT_CLASS} />}
          </Field>
        )}
        <Field label="Contenido">
          {(p) => <textarea {...p} rows={5} required value={contenido} onChange={(e) => setContenido(e.target.value)} className={`${INPUT_CLASS} font-mono text-xs`} />}
        </Field>
      </form>
    </Modal>
  );
}

function TestSendModal({
  template,
  onClose,
  onSent,
}: {
  template: TemplateDetail;
  onClose: () => void;
  onSent: (delivery: DeliveryDetail) => void;
}) {
  const [destino, setDestino] = useState(template.canal === 'EMAIL' ? 'prueba@cliente.example' : '+34600112233');
  const [nombreDestinatario, setNombreDestinatario] = useState('Destinatario de prueba');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [result, setResult] = useState<DeliveryDetail | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const delivery = await testSendTemplate(template.id, {
        destino: destino.trim(),
        nombreDestinatario: nombreDestinatario.trim() || 'Destinatario de prueba',
        bypassCalendarioLaboral: true,
      });
      setResult(delivery);
      onSent(delivery);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Enviar prueba simulada (FR-79)"
      description="Registra un envío marcado como prueba (es_prueba = 1) sin alterar ninguna factura real."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cerrar
          </Button>
          <Button type="submit" form="test-send-form" busy={submitting} busyLabel="Enviando…">
            Ejecutar prueba
          </Button>
        </>
      }
    >
      <form id="test-send-form" onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field
          label={template.canal === 'EMAIL' ? 'Correo de prueba' : 'Teléfono E.164 de prueba'}
          hint={template.canal === 'EMAIL' ? 'Puede probar *@bounce.test o *@softbounce.test.' : 'Formato internacional, p. ej. +34600112233.'}
        >
          {(p) => <input {...p} type="text" required value={destino} onChange={(e) => setDestino(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Nombre del destinatario">
          {(p) => <input {...p} type="text" value={nombreDestinatario} onChange={(e) => setNombreDestinatario(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        {result !== null && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-emerald-900">Prueba completada</span>
              <DeliveryStatusBadge estado={result.estado} />
            </div>
            <p className="text-emerald-800">{result.resultadoEntrega}</p>
          </div>
        )}
      </form>
    </Modal>
  );
}

function RestoreVersionModal({
  template,
  numeroVersion,
  onClose,
  onRestored,
}: {
  template: TemplateDetail;
  numeroVersion: number;
  onClose: () => void;
  onRestored: (updated: TemplateDetail) => void;
}) {
  const [motivo, setMotivo] = useState(`Restauración de texto validado v${numeroVersion}`);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await restoreTemplateVersion(template.id, {
        numeroVersion,
        motivoCambio: motivo.trim(),
        version: template.version,
      });
      onRestored(updated);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={`Restaurar versión v${numeroVersion}`}
      description="Creará una nueva versión inmutable en el historial con el contenido de la versión seleccionada (FR-80)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="restore-version-form" busy={submitting} busyLabel="Restaurando…" disabled={motivo.trim().length < 3}>
            Confirmar restauración
          </Button>
        </>
      }
    >
      <form id="restore-version-form" onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Motivo de la restauración">
          {(p) => <input {...p} type="text" required value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
