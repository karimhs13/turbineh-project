import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { EmissionPreviewDto, EmitInvoiceResponse, InvoiceDetail } from '../../../shared/schemas/invoices';
import { toClientError, type ApiClientError } from '../../api/client';
import { emitInvoice, getEmissionPreview } from '../../api/billing';
import { invoicePreviewPdfUrl } from '../../api/documents';
import { Alert, Button, Field, INPUT_CLASS, Modal, Spinner } from '../../components/ui';
import { formatBusinessDate, todayBusinessDate } from '../clients/clientUi';
import { money, newIdempotencyKey, TotalsSummary } from './billingUi';

/** Modal genérico de acción con texto (motivo/comentarios) y gestión de 409 con recarga. */
export function ReasonModal({
  title,
  description,
  label,
  confirmLabel,
  minLength,
  optional = false,
  danger = false,
  children,
  submit,
  onClose,
  onReload,
}: {
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  minLength: number;
  optional?: boolean;
  danger?: boolean;
  children?: ReactNode;
  submit: (text: string) => Promise<void>;
  onClose: () => void;
  onReload: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const trimmed = text.trim();
  const valid = optional ? trimmed.length === 0 || trimmed.length >= minLength : trimmed.length >= minLength;
  const formId = `reason-${title.replace(/\s+/g, '-').toLowerCase()}`;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submit(trimmed);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={title}
      description={description}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} variant={danger ? 'danger' : 'primary'} busy={submitting} busyLabel="Procesando…" disabled={!valid}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert
            tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload} className="shrink-0">
                  Recargar ficha
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        {children}
        <Field
          label={label}
          hint={optional ? (minLength > 1 ? `Opcional (mínimo ${minLength} caracteres si lo indica).` : 'Opcional.') : `Mínimo ${minLength} caracteres.`}
          error={!valid && trimmed.length > 0 ? `Mínimo ${minLength} caracteres.` : undefined}
        >
          {(p) => <textarea {...p} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

/** Confirmación explícita de una acción irreversible sin texto (p. ej. eliminar borrador, FR-42). */
export function ConfirmModal({
  title,
  description,
  confirmLabel,
  submit,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  submit: () => Promise<void>;
  onClose: () => void;
}) {
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const run = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await submit();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };
  return (
    <Modal
      title={title}
      description={description}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => void run()} busy={submitting} busyLabel="Procesando…">
            {confirmLabel}
          </Button>
        </>
      }
    >
      {error !== null ? (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      ) : (
        <p className="text-sm text-slate-600">Esta acción no se puede deshacer.</p>
      )}
    </Modal>
  );
}

function PartyBlock({ title, lines }: { title: string; lines: Array<string | null> }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-xs">
      <p className="mb-1 font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      {lines
        .filter((l): l is string => l !== null && l !== '')
        .map((l) => (
          <p key={l} className="text-slate-800">
            {l}
          </p>
        ))}
    </div>
  );
}

/**
 * Modal de Emisión Irreversible (FR-42, FR-58, NFR-24): vista previa sin efectos (snapshot emisor/receptor, serie,
 * tasa de cambio, totales e IVA), bloqueos en rojo, advertencias en ámbar, confirmación obligatoria y una
 * `Idempotency-Key` por intento (se regenera si cambian los parámetros de emisión).
 */
export function EmissionModal({
  invoice,
  onClose,
  onDone,
  onReload,
}: {
  invoice: InvoiceDetail;
  onClose: () => void;
  onDone: (result: EmitInvoiceResponse) => void;
  onReload: () => void;
}) {
  const [fechaEmision, setFechaEmision] = useState(todayBusinessDate());
  const [preview, setPreview] = useState<EmissionPreviewDto | null>(null);
  const [previewError, setPreviewError] = useState<ApiClientError | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [enviarAutomaticamente, setEnviarAutomaticamente] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaEmision)) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setPreviewError(null);
    setIdempotencyKey(newIdempotencyKey());
    getEmissionPreview(invoice.id, { fechaEmision }, controller.signal)
      .then(setPreview)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setPreview(null);
          setPreviewError(toClientError(caught));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [invoice.id, fechaEmision]);

  const hasEmailChannel = preview !== null && !preview.advertencias.some((a) => a.codigo === 'SIN_EMAIL_UTILIZABLE');
  const canEmit = preview !== null && preview.puedeEmitir && confirmed && !loading;

  const submit = async () => {
    if (!canEmit || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      onDone(
        await emitInvoice(
          invoice.id,
          {
            version: invoice.version,
            fechaEmision,
            ...(hasEmailChannel && enviarAutomaticamente ? { enviarAutomaticamente: true } : {}),
          },
          idempotencyKey,
        ),
      );
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  const snapshot = preview?.snapshotPrevisto ?? null;
  return (
    <Modal
      title="Emitir factura"
      description="La emisión asigna el número oficial de la serie y congela los datos fiscales: es legalmente irreversible."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} busy={submitting} busyLabel="Procesando…" disabled={!canEmit}>
            Emitir factura
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error !== null && (
          <Alert
            tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
            title="No se pudo emitir la factura"
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload} className="shrink-0">
                  Recargar ficha
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        <Field label="Fecha de emisión" hint="Determina la serie anual y la tasa de cambio histórica aplicable.">
          {(p) => <input {...p} type="date" value={fechaEmision} disabled={submitting} onChange={(e) => setFechaEmision(e.target.value)} className={`${INPUT_CLASS} sm:max-w-xs`} />}
        </Field>

        {loading && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Calculando la vista previa…
          </p>
        )}
        {previewError !== null && (
          <Alert tone="error" requestId={previewError.requestId}>
            {previewError.message}
          </Alert>
        )}

        {preview !== null && !loading && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-600">Revise el aspecto visual antes de emitir (sin consumir número de serie).</span>
              <a
                href={invoicePreviewPdfUrl(invoice.id)}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 shadow-sm hover:bg-slate-50"
              >
                Abrir vista previa PDF (borrador)
              </a>
            </div>
            {preview.bloqueos.length > 0 && (
              <Alert tone="error" title="Bloqueos: la factura no puede emitirse">
                <ul className="list-disc space-y-1 pl-5">
                  {preview.bloqueos.map((b) => (
                    <li key={b.codigo}>{b.mensaje}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {preview.advertencias.length > 0 && (
              <Alert tone="warning" title="Advertencias (no impiden emitir)">
                <ul className="list-disc space-y-1 pl-5">
                  {preview.advertencias.map((a) => (
                    <li key={a.codigo}>{a.mensaje}</li>
                  ))}
                </ul>
              </Alert>
            )}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Número que se asignará</dt>
                <dd className="font-mono font-semibold text-slate-900">{preview.serie?.siguienteNumero ?? 'Sin serie activa'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Vencimiento</dt>
                <dd className="text-slate-900">{formatBusinessDate(preview.fechaVencimiento)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Tasa que se congelará</dt>
                <dd className="text-slate-900">
                  {preview.tasaCambio === null
                    ? 'No disponible'
                    : preview.tasaCambio.esIdentidad
                      ? `Misma divisa (${preview.monedaBase})`
                      : `1 ${preview.divisa} = ${preview.tasaCambio.tasaDecimal.replace('.', ',')} ${preview.monedaBase}`}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Entrega prevista</dt>
                <dd className="text-slate-900">Pendiente de envío</dd>
              </div>
            </dl>
            {snapshot !== null && (
              <div className="grid gap-2 sm:grid-cols-2">
                <PartyBlock
                  title="Emisor"
                  lines={[snapshot.emisor.nombreEmpresa, snapshot.emisor.identificacionFiscal, snapshot.emisor.direccionFiscal, `${snapshot.emisor.codigoPostal ?? ''} ${snapshot.emisor.ciudad} (${snapshot.emisor.pais})`.trim()]}
                />
                <PartyBlock
                  title="Receptor"
                  lines={[snapshot.receptor.razonSocial, snapshot.receptor.idFiscal, snapshot.receptor.direccionFiscal, `${snapshot.receptor.codigoPostal ?? ''} ${snapshot.receptor.ciudad} (${snapshot.receptor.pais})`.trim()]}
                />
              </div>
            )}
            <div className="rounded-lg bg-slate-50 p-3">
              <TotalsSummary
                totals={preview}
                divisa={preview.divisa}
                equivalencia={
                  preview.divisa !== preview.monedaBase && preview.importeTotalMonedaBaseCents !== null
                    ? { cents: preview.importeTotalMonedaBaseCents, currency: preview.monedaBase, label: `Equivalencia en ${preview.monedaBase}` }
                    : null
                }
              />
            </div>
            {(preview.categoriaNombre !== null || preview.centroCosteNombre !== null) && (
              <p className="text-xs text-slate-500">
                {[
                  preview.categoriaNombre !== null ? `Categoría que se congelará: ${preview.categoriaNombre}` : null,
                  preview.centroCosteNombre !== null ? `Centro de coste: ${preview.centroCosteNombre}` : null,
                ]
                  .filter((part): part is string => part !== null)
                  .join(' · ')}
              </p>
            )}
            <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${preview.puedeEmitir && hasEmailChannel ? 'border-slate-200 bg-slate-50/70' : 'border-slate-200 bg-slate-50 text-slate-400'}`}>
              <input
                type="checkbox"
                checked={hasEmailChannel && enviarAutomaticamente}
                disabled={!preview.puedeEmitir || !hasEmailChannel || submitting}
                onChange={(e) => {
                  setEnviarAutomaticamente(e.target.checked);
                  setIdempotencyKey(newIdempotencyKey());
                }}
                className="mt-0.5"
              />
              <span>
                Enviar factura automáticamente por correo tras emitir
                {!hasEmailChannel && (
                  <span className="mt-0.5 block text-xs text-amber-700">
                    Deshabilitado: el cliente no dispone de contactos de facturación con email utilizable (FR-32). La factura puede emitirse igualmente con entrega PENDIENTE.
                  </span>
                )}
              </span>
            </label>
            <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${preview.puedeEmitir ? 'border-slate-300' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
              <input type="checkbox" checked={confirmed} disabled={!preview.puedeEmitir || submitting} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
              <span>Confirmo que esta emisión asignará número oficial, congelará el PDF legal en R2 y será legalmente irreversible.</span>
            </label>
            <p className="text-xs text-slate-400">
              Total a emitir: {money(preview.importeTotalCents, preview.divisa)}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
