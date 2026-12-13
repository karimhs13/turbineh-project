import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { CentroCostePublic } from '../../../shared/schemas/billing-catalog';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { createCostCenter, listCostCenters, setCostCenterActive, updateCostCenter } from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, INPUT_CLASS, Modal, Spinner } from '../../components/ui';

function CostCenterModal({ clienteId, center, onClose, onSaved }: { clienteId: string; center: CentroCostePublic | null; onClose: () => void; onSaved: () => void }) {
  const [codigo, setCodigo] = useState(center?.codigo ?? '');
  const [nombre, setNombre] = useState(center?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(center?.descripcion ?? '');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (center === null) await createCostCenter(clienteId, { codigo, nombre, descripcion: descripcion || null });
      else await updateCostCenter(clienteId, center.id, { version: center.version, codigo, nombre, descripcion: descripcion || null });
      onSaved();
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };
  return (
    <Modal
      title={center === null ? 'Nuevo centro de coste' : 'Editar centro de coste'}
      description="Proyecto o ubicación del cliente para imputar facturas y presupuestos (FR-23)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="cost-center-form" busy={submitting} busyLabel="Procesando…">
            Guardar
          </Button>
        </>
      }
    >
      <form id="cost-center-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone={error.code === 'CONFLICT' ? 'warning' : 'error'} requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        <Field label="Código" error={fieldErrors['codigo']} hint="Letras, números, guiones (se guarda en mayúsculas).">
          {(p) => <input {...p} value={codigo} onChange={(e) => setCodigo(e.target.value)} className={`${INPUT_CLASS} font-mono uppercase`} maxLength={32} />}
        </Field>
        <Field label="Nombre" error={fieldErrors['nombre']}>
          {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} maxLength={120} />}
        </Field>
        <Field label="Descripción (opcional)" error={fieldErrors['descripcion']}>
          {(p) => <textarea {...p} rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={INPUT_CLASS} maxLength={300} />}
        </Field>
      </form>
    </Modal>
  );
}

/** Tarjeta «Centros de coste» de la ficha de cliente (FR-23): alta, edición y (des)activación con `clients.update`. */
export default function ClientCostCentersCard({ clienteId }: { clienteId: string }) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('clients.update');
  const [items, setItems] = useState<CentroCostePublic[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [editing, setEditing] = useState<CentroCostePublic | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await listCostCenters(clienteId));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [clienteId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (c: CentroCostePublic) => {
    setBusy(c.id);
    try {
      await setCostCenterActive(clienteId, c.id, !c.activo, c.version);
      toast.show(c.activo ? 'Centro de coste desactivado.' : 'Centro de coste reactivado.');
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Centros de coste" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Centros de coste</h2>
        {canManage && (
          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setEditing('new')}>
            Nuevo centro de coste
          </Button>
        )}
      </div>
      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {items === null && error === null && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Cargando centros de coste…
        </p>
      )}
      {items !== null && items.length === 0 && <p className="text-sm text-slate-500">Este cliente no tiene centros de coste.</p>}
      {items !== null && items.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {items.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className={`font-medium ${c.activo ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                  <span className="mr-2 font-mono text-xs text-slate-500">{c.codigo}</span>
                  {c.nombre}
                </p>
                {c.descripcion && <p className="text-xs text-slate-500">{c.descripcion}</p>}
              </div>
              {canManage && (
                <div className="flex gap-2">
                  <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(c)}>
                    Editar
                  </Button>
                  <Button variant="ghost" className="px-2 py-1 text-xs" busy={busy === c.id} onClick={() => void toggle(c)}>
                    {c.activo ? 'Desactivar' : 'Reactivar'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing !== null && (
        <CostCenterModal
          clienteId={clienteId}
          center={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show('Centro de coste guardado.');
            void load();
          }}
        />
      )}
    </section>
  );
}
