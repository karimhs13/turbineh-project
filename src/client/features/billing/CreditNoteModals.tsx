import { useState, type FormEvent } from 'react';
import type {
  ApproveCreditNoteResponse,
  CreditNoteDetail,
  CreditNoteSummaryItem,
  TipoRectificacion,
} from '../../../shared/schemas/credit-notes';
import type { InvoiceDetail } from '../../../shared/schemas/invoices';
import { toClientError, type ApiClientError } from '../../api/client';
import { approveAndEmitCreditNote, rejectCreditNote, requestCreditNote } from '../../api/credit-notes';
import { Alert, Button, Field, INPUT_CLASS, Modal } from '../../components/ui';
import { todayBusinessDate } from '../clients/clientUi';
import { computeTotals, money, newIdempotencyKey } from './billingUi';
import LineItemsEditor, { emptyLine, toLineInput, type LineDraft } from './LineItemsEditor';

/**
 * Modal para solicitar una factura rectificativa TOTAL o PARCIAL (FR-87, RB-15).
 * Muestra vista previa en vivo del importe a abonar y el saldo pendiente resultante; conserva los datos si hay error.
 */
export function RequestCreditNoteModal({
  invoice,
  onClose,
  onCreated,
}: {
  invoice: InvoiceDetail;
  onClose: () => void;
  onCreated: (creditNote: CreditNoteDetail) => void;
}) {
  const [tipo, setTipo] = useState<TipoRectificacion>('PARCIAL');
  const [motivo, setMotivo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => [emptyLine()]);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const restante = invoice.importeRectificableRestanteCents;

  const parsedLines = lines.map((l) => toLineInput(l));
  const validLineInputs = parsedLines.map((p) => p.input).filter((i): i is NonNullable<typeof i> => i !== null);
  const partialTotals = computeTotals(validLineInputs);

  const estimatedCreditCents = tipo === 'TOTAL' ? restante : partialTotals.importeTotalCents;
  const exceedsRemaining = tipo === 'PARCIAL' && estimatedCreditCents > restante;
  const projectedBalanceCents = Math.max(0, invoice.saldoPendienteCents - estimatedCreditCents);
  const projectedClientCreditCents = Math.max(0, estimatedCreditCents - invoice.saldoPendienteCents);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setShowErrors(true);
    setError(null);

    const trimmedMotivo = motivo.trim();
    if (trimmedMotivo.length < 10) return;

    if (tipo === 'PARCIAL') {
      if (parsedLines.some((p) => p.input === null) || validLineInputs.length === 0) return;
      if (partialTotals.importeTotalCents <= 0 || partialTotals.importeTotalCents > restante) return;
    }

    setSubmitting(true);
    try {
      const created = await requestCreditNote(invoice.id, {
        tipoRectificacion: tipo,
        motivo: trimmedMotivo,
        ...(tipo === 'PARCIAL'
          ? {
              lineas: validLineInputs.map((l) => ({
                descripcion: l.descripcion,
                cantidadX100: l.cantidadX100,
                precioUnitarioCents: l.precioUnitarioCents,
                descuentoBps: l.descuentoBps,
                impuestoBps: l.impuestoBps,
              })),
            }
          : {}),
      });
      onCreated(created);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Solicitar factura rectificativa"
      description={`Factura original ${invoice.numeroFactura ?? invoice.id} · Remanente rectificable: ${money(restante, invoice.divisa)}. La solicitud requerirá aprobación administrativa antes de numerarse.`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="request-credit-note-form"
            busy={submitting}
            busyLabel="Enviando solicitud…"
            disabled={exceedsRemaining}
          >
            Solicitar rectificativa
          </Button>
        </>
      }
    >
      <form id="request-credit-note-form" noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" title="No se pudo crear la solicitud" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-slate-600">Tipo de rectificación</legend>
          <div className="grid grid-cols-2 gap-2">
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                tipo === 'PARCIAL' ? 'border-brand-600 bg-brand-50 font-semibold text-brand-900' : 'border-slate-200 text-slate-700'
              }`}
            >
              <input
                type="radio"
                name="tipoRectificacion"
                value="PARCIAL"
                checked={tipo === 'PARCIAL'}
                disabled={submitting}
                onChange={() => setTipo('PARCIAL')}
              />
              Parcial (abono por líneas)
            </label>
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                tipo === 'TOTAL' ? 'border-brand-600 bg-brand-50 font-semibold text-brand-900' : 'border-slate-200 text-slate-700'
              }`}
            >
              <input
                type="radio"
                name="tipoRectificacion"
                value="TOTAL"
                checked={tipo === 'TOTAL'}
                disabled={submitting}
                onChange={() => setTipo('TOTAL')}
              />
              Total (100 % restante)
            </label>
          </div>
        </fieldset>

        <Field
          label="Motivo legal de la rectificación"
          hint="Obligatorio (mínimo 10 caracteres). Figurará en el PDF de la nota de crédito."
          error={showErrors && motivo.trim().length < 10 ? 'Indique el motivo legal de la rectificación (mínimo 10 caracteres).' : undefined}
        >
          {(p) => (
            <textarea
              {...p}
              rows={3}
              maxLength={500}
              value={motivo}
              disabled={submitting}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: Ajuste comercial acordado o corrección de unidades facturadas…"
              className={INPUT_CLASS}
            />
          )}
        </Field>

        {tipo === 'PARCIAL' ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Líneas a abonar</p>
            <LineItemsEditor
              lines={lines}
              onChange={setLines}
              concepts={[]}
              divisa={invoice.divisa}
              disabled={submitting}
              showErrors={showErrors}
            />
            {exceedsRemaining && (
              <Alert tone="error">
                El importe calculado ({money(estimatedCreditCents, invoice.divisa)}) supera el remanente rectificable de la factura ({money(restante, invoice.divisa)}).
              </Alert>
            )}
          </div>
        ) : (
          <Alert tone="info">
            Se rectificará automáticamente el 100 % del remanente pendiente ({money(restante, invoice.divisa)}). Al aprobarse y emitirse, la factura original pasará a estado <strong>RECTIFICADA</strong>.
          </Alert>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Vista previa del impacto contable</p>
          <dl className="space-y-1">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-600">Importe a abonar</dt>
              <dd className="font-semibold tabular-nums text-rose-700">− {money(estimatedCreditCents, invoice.divisa)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-600">Saldo pendiente actual</dt>
              <dd className="tabular-nums text-slate-900">{money(invoice.saldoPendienteCents, invoice.divisa)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-600">Saldo pendiente resultante</dt>
              <dd className="font-semibold tabular-nums text-slate-900">{money(projectedBalanceCents, invoice.divisa)}</dd>
            </div>
            {projectedClientCreditCents > 0 && (
              <div className="flex justify-between gap-2 border-t border-slate-200 pt-1">
                <dt className="text-teal-700">Crédito a favor del cliente</dt>
                <dd className="font-semibold tabular-nums text-teal-700">{money(projectedClientCreditCents, invoice.divisa)}</dd>
              </div>
            )}
          </dl>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Modal de confirmación irreversible para aprobar y emitir una rectificativa (FR-42, FR-87, NFR-24).
 */
export function ApproveCreditNoteModal({
  creditNote,
  currentInvoiceBalanceCents,
  onClose,
  onApproved,
  onReload,
}: {
  creditNote: CreditNoteSummaryItem;
  currentInvoiceBalanceCents?: number | undefined;
  onClose: () => void;
  onApproved: (result: ApproveCreditNoteResponse) => void;
  onReload: () => void;
}) {
  const [fechaEmision, setFechaEmision] = useState(todayBusinessDate());
  const [comentarios, setComentarios] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const projectedBalance =
    currentInvoiceBalanceCents === undefined ? null : Math.max(0, currentInvoiceBalanceCents - creditNote.importeRectificacionCents);

  const submit = async () => {
    if (!confirmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await approveAndEmitCreditNote(
        creditNote.id,
        {
          version: creditNote.version,
          fechaEmision,
          ...(comentarios.trim().length > 0 ? { comentarios: comentarios.trim() } : {}),
        },
        idempotencyKey,
      );
      onApproved(result);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Aprobar y emitir factura rectificativa"
      description="Esta operación asignará un número correlativo de la serie RECTIFICATIVA, generará el PDF inmutable en R2 y recalculará el saldo de la factura original."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} busy={submitting} busyLabel="Procesando…" disabled={!confirmed}>
            Aprobar y emitir
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error !== null && (
          <Alert
            tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
            title="No se pudo emitir la rectificativa"
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload}>
                  Recargar
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}

        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Factura original</dt>
            <dd className="font-mono font-semibold text-slate-900">{creditNote.facturaOriginalNumero ?? creditNote.facturaOriginalId}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Tipo</dt>
            <dd className="font-medium text-slate-900">{creditNote.tipoRectificacion === 'TOTAL' ? 'Rectificación total' : 'Rectificación parcial'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Importe a abonar</dt>
            <dd className="font-semibold tabular-nums text-rose-700">− {money(creditNote.importeRectificacionCents, creditNote.divisa)}</dd>
          </div>
          {projectedBalance !== null && (
            <div>
              <dt className="text-xs text-slate-500">Nuevo saldo pendiente</dt>
              <dd className="font-semibold tabular-nums text-slate-900">{money(projectedBalance, creditNote.divisa)}</dd>
            </div>
          )}
          <div className="col-span-2">
            <dt className="text-xs text-slate-500">Motivo</dt>
            <dd className="text-slate-700">{creditNote.motivo}</dd>
          </div>
        </dl>

        <Field label="Fecha de emisión contable">
          {(p) => (
            <input
              {...p}
              type="date"
              value={fechaEmision}
              disabled={submitting}
              onChange={(e) => {
                setFechaEmision(e.target.value);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={`${INPUT_CLASS} sm:max-w-xs`}
            />
          )}
        </Field>

        <Field label="Comentarios de aprobación (opcional)">
          {(p) => (
            <textarea
              {...p}
              rows={2}
              maxLength={500}
              value={comentarios}
              disabled={submitting}
              onChange={(e) => {
                setComentarios(e.target.value);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={INPUT_CLASS}
            />
          )}
        </Field>

        <label className="flex items-start gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={submitting}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5"
          />
          <span>Confirmo que emitir esta factura rectificativa asignará número oficial y congelará su PDF de forma irreversible.</span>
        </label>
      </div>
    </Modal>
  );
}

/** Modal para rechazar una solicitud de factura rectificativa con motivo obligatorio. */
export function RejectCreditNoteModal({
  creditNote,
  onClose,
  onRejected,
  onReload,
}: {
  creditNote: CreditNoteSummaryItem;
  onClose: () => void;
  onRejected: (updated: CreditNoteDetail) => void;
  onReload: () => void;
}) {
  const [comentarios, setComentarios] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const trimmed = comentarios.trim();
  const valid = trimmed.length >= 5;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await rejectCreditNote(creditNote.id, { version: creditNote.version, comentarios: trimmed });
      onRejected(updated);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Rechazar solicitud de rectificativa"
      description="La solicitud pasará a estado RECHAZADA sin consumir número de serie ni modificar el saldo de la factura original."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="reject-credit-note-form" variant="danger" busy={submitting} busyLabel="Procesando…" disabled={!valid}>
            Rechazar solicitud
          </Button>
        </>
      }
    >
      <form id="reject-credit-note-form" noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        {error !== null && (
          <Alert
            tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload}>
                  Recargar
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        <Field
          label="Motivo del rechazo"
          hint="Obligatorio (mínimo 5 caracteres)."
          error={!valid && trimmed.length > 0 ? 'Indique al menos 5 caracteres.' : undefined}
        >
          {(p) => (
            <textarea
              {...p}
              rows={3}
              maxLength={500}
              value={comentarios}
              disabled={submitting}
              onChange={(e) => setComentarios(e.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
