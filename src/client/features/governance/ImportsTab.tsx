import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { parseDecimalToCents } from '../../../shared/money';
import type { ClientSummary } from '../../../shared/schemas/clients';
import type {
  ClientsCsvPreviewResponse,
  ImportBatchDto,
} from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import { listClients } from '../../api/clients';
import {
  commitClientsCsv,
  importMigratedInvoice,
  listImportBatches,
  previewClientsCsv,
} from '../../api/governance';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { formatUtcShort as formatUtcInstant, SimpleField as Field } from './governanceUi';

const SAMPLE_CSV = `nombre,sector,ciudad,paisComercial,idFiscal,razonSocial,direccionFiscal,ciudadFiscal,paisFiscal,divisa,contactoNombre,contactoEmail
Energia Verde Sur S.L.,Energia,Granada,ES,B-18000901,Energia Verde Sur S.L.,Calle Sol 4,Granada,ES,EUR,Ana Ruiz,ana.ruiz@energiaverdesur.example
Logistica Costa S.A.,Logistica,Valencia,ES,A-46000902,Logistica Costa S.A.,Av Puerto 22,Valencia,ES,EUR,Luis Mora,luis.mora@logisticacosta.example`;

export default function ImportsTab() {
  const toast = useToast();

  // Estado CSV
  const [csvFilename, setCsvFilename] = useState('clientes_importacion.csv');
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [delimiter, setDelimiter] = useState<'auto' | ',' | ';'>('auto');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [csvConfirm, setCsvConfirm] = useState(false);
  const [preview, setPreview] = useState<ClientsCsvPreviewResponse | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  // Estado factura migrada
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [migClientId, setMigClientId] = useState('');
  const [migNumber, setMigNumber] = useState('');
  const [migFechaEmision, setMigFechaEmision] = useState('2026-10-15');
  const [migFechaVenc, setMigFechaVenc] = useState('2026-11-14');
  const [migEstado, setMigEstado] = useState<'EMITIDA' | 'VENCIDA' | 'PAGADA' | 'INCOBRABLE'>('PAGADA');
  const [migDivisa, setMigDivisa] = useState('EUR');
  const [migDesc, setMigDesc] = useState('Servicio histórico migrado');
  const [migImporteEur, setMigImporteEur] = useState('450.00');
  const [migIvaPct, setMigIvaPct] = useState('21');
  const [migPdfBase64, setMigPdfBase64] = useState<string | undefined>(undefined);
  const [migPdfName, setMigPdfName] = useState<string | undefined>(undefined);
  const [migBusy, setMigBusy] = useState(false);

  // Historial lotes
  const [batches, setBatches] = useState<ImportBatchDto[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const [bRes, cRes] = await Promise.all([
        listImportBatches({ page: 1, pageSize: 20 }),
        listClients({ page: 1, pageSize: 50 }),
      ]);
      setBatches(bRes.items);
      setClients(cRes.items);
      if (cRes.items.length > 0 && !migClientId) {
        setMigClientId(cRes.items[0]!.id);
      }
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoadingBatches(false);
    }
  }, [migClientId]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const onCsvFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFilename(file.name);
    setCsvText(await file.text());
    setPreview(null);
  };

  const onPreviewCsv = async () => {
    setCsvBusy(true);
    setError(null);
    setCsvConfirm(false);
    try {
      const res = await previewClientsCsv({ nombreArchivo: csvFilename, csvText, delimiter });
      setPreview(res);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setCsvBusy(false);
    }
  };

  const onCommitCsv = async () => {
    if (!preview || !csvConfirm) return;
    setCsvBusy(true);
    setError(null);
    try {
      const res = await commitClientsCsv({
        nombreArchivo: csvFilename,
        csvText,
        delimiter,
        skipDuplicates,
        confirmacionExplicita: true,
      });
      toast.show(
        `Lote CSV procesado: ${res.batch.filasImportadas} importado(s), ${res.batch.filasOmitidas} omitido(s), ${res.batch.filasErroneas} con error.`,
      );
      setPreview(null);
      setCsvConfirm(false);
      await loadBatches();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setCsvBusy(false);
    }
  };

  const onPdfFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setMigPdfBase64(undefined);
      setMigPdfName(undefined);
      return;
    }
    setMigPdfName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMigPdfBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const onSubmitMigrated = async (e: FormEvent) => {
    e.preventDefault();
    setMigBusy(true);
    setError(null);
    try {
      const precioUnitarioCents = Number(parseDecimalToCents(migImporteEur.trim()));
      const impuestoBps = Math.round(Number(migIvaPct) * 100);
      const res = await importMigratedInvoice({
        clienteId: migClientId,
        numeroFacturaExterno: migNumber.trim(),
        fechaEmision: migFechaEmision,
        fechaVencimiento: migFechaVenc,
        estado: migEstado,
        divisa: migDivisa.trim().toUpperCase(),
        lineas: [
          {
            descripcion: migDesc.trim(),
            cantidadX100: 100,
            precioUnitarioCents,
            descuentoBps: 0,
            impuestoBps,
          },
        ],
        ...(migPdfBase64 ? { pdfBase64: migPdfBase64, pdfNombreOriginal: migPdfName } : {}),
      });
      toast.show(`Factura histórica MIGRADA ${res.numeroFactura} registrada sin alterar la serie activa.`);
      setMigNumber('');
      setMigPdfBase64(undefined);
      setMigPdfName(undefined);
      await loadBatches();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setMigBusy(false);
    }
  };

  const importableCount = preview
    ? preview.filasValidas + (skipDuplicates ? 0 : preview.filasDuplicadas)
    : 0;

  return (
    <div className="space-y-8">
      {error !== null && (
        <Alert tone="error" title="Error en importación" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {/* 1. Asistente CSV de Clientes */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Asistente de Importación CSV de Clientes (FR-70)</h2>
          <p className="text-xs text-slate-500">
            Validación fila a fila aislando errores (NFR-43) y detección de duplicados por NIF sin fusión automática (RB-19).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="csv-file" label="Subir archivo .csv">
            <input id="csv-file" type="file" accept=".csv,text/csv" onChange={(e) => void onCsvFileUpload(e)} className="text-xs" />
          </Field>
          <Field id="csv-name" label="Nombre del lote">
            <input id="csv-name" className={INPUT_CLASS} value={csvFilename} onChange={(e) => setCsvFilename(e.target.value)} />
          </Field>
          <Field id="csv-delim" label="Separador">
            <select
              id="csv-delim"
              className={INPUT_CLASS}
              value={delimiter}
              onChange={(e) => setDelimiter(e.target.value as 'auto' | ',' | ';')}
            >
              <option value="auto">Automático (, o ;)</option>
              <option value=",">Coma (,)</option>
              <option value=";">Punto y coma (;)</option>
            </select>
          </Field>
        </div>

        <Field id="csv-text" label="Contenido CSV (puede editar o pegar filas directamente)">
          <textarea
            id="csv-text"
            rows={6}
            className={`${INPUT_CLASS} font-mono text-xs`}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreview(null);
            }}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={() => void onPreviewCsv()} busy={csvBusy} busyLabel="Procesando...">
            Previsualizar y validar filas
          </Button>
          {preview !== null && (
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">
                Válidas: {preview.filasValidas}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">
                Duplicados: {preview.filasDuplicadas}
              </span>
              <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-700">
                Errores: {preview.filasErroneas}
              </span>
            </div>
          )}
        </div>

        {preview !== null && (
          <div className="space-y-4 border-t border-slate-200 pt-4">
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Fila</th>
                    <th className="px-3 py-2">Estado</th>
                    <th className="px-3 py-2">Cliente / NIF</th>
                    <th className="px-3 py-2">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${
                            r.estado === 'VALIDA'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.estado === 'ADVERTENCIA_DUPLICADO'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {r.estado === 'VALIDA' ? 'Válida' : r.estado === 'ADVERTENCIA_DUPLICADO' ? 'Duplicado' : 'Error'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {r.datos ? `${r.datos.nombre} (${r.datos.idFiscal})` : '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {r.errores.length > 0
                          ? r.errores.join(' ')
                          : r.advertencias.length > 0
                            ? r.advertencias.join(' ')
                            : 'Lista para importar.'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-3 rounded-lg bg-slate-50 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  <span>Omitir filas con NIF duplicado (recomendado, sin fusión automática RB-19)</span>
                </label>
                <label className="flex items-center gap-2 font-medium text-slate-900">
                  <input
                    type="checkbox"
                    checked={csvConfirm}
                    onChange={(e) => setCsvConfirm(e.target.checked)}
                  />
                  <span>Confirmo explícitamente la importación de {importableCount} cliente(s) válido(s) (FR-81)</span>
                </label>
              </div>
              <Button
                onClick={() => void onCommitCsv()}
                disabled={!csvConfirm || importableCount === 0}
                busy={csvBusy}
                busyLabel="Procesando..."
              >
                Importar {importableCount} clientes válidos
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* 2. Importar Factura Histórica MIGRADA */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Importación Administrativa de Factura Histórica (MIGRADA)</h2>
          <p className="text-xs text-slate-500">
            Preserva el número externo original, no consume serie activa ni dispara correos, WhatsApp ni recordatorios (FR-71, RB-26).
          </p>
        </div>

        <form onSubmit={(e) => void onSubmitMigrated(e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field id="mig-client" label="Cliente" required>
              <select
                id="mig-client"
                className={INPUT_CLASS}
                value={migClientId}
                onChange={(e) => setMigClientId(e.target.value)}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.idFiscal ?? 'Sin NIF'})
                  </option>
                ))}
              </select>
            </Field>
            <Field id="mig-num" label="Número de factura externo" required>
              <input
                id="mig-num"
                placeholder="OLD-2025-000123"
                className={INPUT_CLASS}
                value={migNumber}
                onChange={(e) => setMigNumber(e.target.value)}
                required
              />
            </Field>
            <Field id="mig-estado" label="Estado contable" required>
              <select
                id="mig-estado"
                className={INPUT_CLASS}
                value={migEstado}
                onChange={(e) => setMigEstado(e.target.value as typeof migEstado)}
              >
                <option value="PAGADA">PAGADA (saldo 0)</option>
                <option value="EMITIDA">EMITIDA (saldo pendiente)</option>
                <option value="VENCIDA">VENCIDA (saldo pendiente)</option>
                <option value="INCOBRABLE">INCOBRABLE</option>
              </select>
            </Field>
            <Field id="mig-emi" label="Fecha de emisión" required>
              <input
                id="mig-emi"
                type="date"
                className={INPUT_CLASS}
                value={migFechaEmision}
                onChange={(e) => setMigFechaEmision(e.target.value)}
                required
              />
            </Field>
            <Field id="mig-venc" label="Fecha de vencimiento" required>
              <input
                id="mig-venc"
                type="date"
                className={INPUT_CLASS}
                value={migFechaVenc}
                onChange={(e) => setMigFechaVenc(e.target.value)}
                required
              />
            </Field>
            <Field id="mig-divisa" label="Divisa (ISO-3)" required>
              <input
                id="mig-divisa"
                maxLength={3}
                className={INPUT_CLASS}
                value={migDivisa}
                onChange={(e) => setMigDivisa(e.target.value.toUpperCase())}
                required
              />
            </Field>
            <Field id="mig-desc" label="Concepto / Línea" required>
              <input
                id="mig-desc"
                className={INPUT_CLASS}
                value={migDesc}
                onChange={(e) => setMigDesc(e.target.value)}
                required
              />
            </Field>
            <Field id="mig-imp" label={`Base imponible (${migDivisa})`} required>
              <input
                id="mig-imp"
                className={INPUT_CLASS}
                value={migImporteEur}
                onChange={(e) => setMigImporteEur(e.target.value)}
                required
              />
            </Field>
            <Field id="mig-iva" label="IVA (%)" required>
              <input
                id="mig-iva"
                type="number"
                min={0}
                max={100}
                className={INPUT_CLASS}
                value={migIvaPct}
                onChange={(e) => setMigIvaPct(e.target.value)}
                required
              />
            </Field>
          </div>

          <Field id="mig-pdf" label="PDF original (opcional, máx. 5 MiB, validado %PDF-)">
            <input id="mig-pdf" type="file" accept="application/pdf,.pdf" onChange={onPdfFileChange} className="text-xs" />
          </Field>

          <div className="flex justify-end">
            <Button type="submit" busy={migBusy} busyLabel="Procesando..." disabled={!migClientId || !migNumber.trim()}>
              Importar factura MIGRADA
            </Button>
          </div>
        </form>
      </section>

      {/* 3. Historial de Lotes */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Historial de Lotes de Importación</h3>
        {loadingBatches ? (
          <TableSkeleton rows={3} />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Archivo</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Resultados</th>
                  <th className="px-4 py-3">Ejecutado por</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      Sin lotes de importación registrados todavía.
                    </td>
                  </tr>
                ) : (
                  batches.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5 text-slate-600">{formatUtcInstant(b.createdAt)}</td>
                      <td className="px-4 py-2.5 font-mono">{b.tipo}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{b.nombreArchivo}</td>
                      <td className="px-4 py-2.5">{b.estado}</td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {b.filasImportadas} imp / {b.filasOmitidas} omit / {b.filasErroneas} err
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{b.ejecutadoPorNombre ?? b.ejecutadoPorUsuarioId}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
