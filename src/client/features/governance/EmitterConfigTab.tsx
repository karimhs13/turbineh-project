import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cents, centsToDecimalString, parseDecimalToCents } from '../../../shared/money';
import type { EmitterConfigResponse } from '../../../shared/schemas/governance';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { getEmitterConfig, updateEmitterConfig } from '../../api/governance';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { SimpleField as Field } from './governanceUi';

interface FormState {
  version: number;
  nombreEmpresa: string;
  identificacionFiscal: string;
  direccionFiscal: string;
  codigoPostal: string;
  ciudad: string;
  pais: string;
  divisaBase: string;
  emailContacto: string;
  telefonoContacto: string;
  plazoPagoDefectoDias: string;
  umbralAprobacionImporteEur: string;
  umbralAprobacionDescuentoPct: string;
  umbralAutoaprobacionEur: string;
  cadenciaRecordatoriosCsv: string;
  retencionBackupsDias: string;
  retencionInformesTemporalesHoras: string;
  apiExternaHabilitada: boolean;
}

function toFormState(data: EmitterConfigResponse): FormState {
  const c = data.config;
  return {
    version: c.version,
    nombreEmpresa: c.nombreEmpresa,
    identificacionFiscal: c.identificacionFiscal,
    direccionFiscal: c.direccionFiscal,
    codigoPostal: c.codigoPostal ?? '',
    ciudad: c.ciudad,
    pais: c.pais,
    divisaBase: c.divisaBase,
    emailContacto: c.emailContacto,
    telefonoContacto: c.telefonoContacto ?? '',
    plazoPagoDefectoDias: String(c.plazoPagoDefectoDias),
    umbralAprobacionImporteEur: centsToDecimalString(cents(c.umbralAprobacionImporteCents)),
    umbralAprobacionDescuentoPct: centsToDecimalString(cents(c.umbralAprobacionDescuentoBps)),
    umbralAutoaprobacionEur: centsToDecimalString(cents(c.umbralAutoaprobacionCents)),
    cadenciaRecordatoriosCsv: c.parametrosGlobales.cadenciaRecordatoriosDias.join(', '),
    retencionBackupsDias: String(c.parametrosGlobales.retencionBackupsDias),
    retencionInformesTemporalesHoras: String(c.parametrosGlobales.retencionInformesTemporalesHoras),
    apiExternaHabilitada: c.parametrosGlobales.apiExternaHabilitada,
  };
}

export default function EmitterConfigTab() {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('governance.config.manage');
  const toast = useToast();

  const [data, setData] = useState<EmitterConfigResponse | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getEmitterConfig();
      setData(res);
      setForm(toFormState(res));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || !canEdit) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});

    try {
      const cadencia = form.cadenciaRecordatoriosCsv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .map((s) => Number(s));

      const updated = await updateEmitterConfig({
        version: form.version,
        nombreEmpresa: form.nombreEmpresa,
        identificacionFiscal: form.identificacionFiscal,
        direccionFiscal: form.direccionFiscal,
        codigoPostal: form.codigoPostal.trim() || null,
        ciudad: form.ciudad,
        pais: form.pais.trim().toUpperCase(),
        divisaBase: form.divisaBase.trim().toUpperCase(),
        emailContacto: form.emailContacto,
        telefonoContacto: form.telefonoContacto.trim() || null,
        plazoPagoDefectoDias: Number(form.plazoPagoDefectoDias),
        umbralAprobacionImporteCents: Number(parseDecimalToCents(form.umbralAprobacionImporteEur.trim())),
        umbralAprobacionDescuentoBps: Number(parseDecimalToCents(form.umbralAprobacionDescuentoPct.trim())),
        umbralAutoaprobacionCents: Number(parseDecimalToCents(form.umbralAutoaprobacionEur.trim())),
        parametrosGlobales: {
          cadenciaRecordatoriosDias: cadencia,
          retencionBackupsDias: Number(form.retencionBackupsDias),
          retencionInformesTemporalesHoras: Number(form.retencionInformesTemporalesHoras),
          apiExternaHabilitada: form.apiExternaHabilitada,
        },
      });
      setData(updated);
      setForm(toFormState(updated));
      toast.show('Configuración global del emisor actualizada. Los cambios rigen solo para futuras operaciones (RB-30).');
    } catch (caught) {
      const err = toClientError(caught);
      setError(err);
      setFieldErrors(fieldErrorsFrom(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading && form === null) return <TableSkeleton rows={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Configuración Global del Emisor</h2>
          <p className="text-xs text-slate-500">
            Datos fiscales de TurbineH, umbrales de aprobación y parámetros globales (FR-14, FR-21, FR-60, RB-30).
          </p>
        </div>
        {data !== null && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
              Caché Singleton: {data.cacheStats.cached ? 'Activa' : 'Invalidada'} · {data.cacheStats.hits} hits / {data.cacheStats.misses} misses
            </span>
            <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-800 ring-1 ring-brand-200">
              v{data.config.version}
            </span>
          </div>
        )}
      </div>

      {!canEdit && (
        <Alert tone="info" title="Modo de solo lectura">
          Solo un <strong>Superadministrador</strong> puede modificar la configuración global del emisor. Como Administrador puede consultar los parámetros vigentes.
        </Alert>
      )}

      {error !== null && (
        <Alert
          tone="error"
          title={error.status === 409 ? 'Conflicto de edición concurrente (409)' : 'No se pudo guardar la configuración'}
          requestId={error.requestId}
          action={
            error.status === 409 ? (
              <Button variant="secondary" onClick={() => void load()}>
                Recargar versión actual
              </Button>
            ) : undefined
          }
        >
          {error.message}
        </Alert>
      )}

      {form !== null && (
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="em-nombre" label="Nombre / Razón social del emisor" required error={fieldErrors['nombreEmpresa']}>
              <input
                id="em-nombre"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.nombreEmpresa}
                onChange={(e) => setForm({ ...form, nombreEmpresa: e.target.value })}
              />
            </Field>
            <Field id="em-nif" label="Identificación fiscal (NIF/CIF)" required error={fieldErrors['identificacionFiscal']}>
              <input
                id="em-nif"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.identificacionFiscal}
                onChange={(e) => setForm({ ...form, identificacionFiscal: e.target.value })}
              />
            </Field>
            <Field id="em-dir" label="Dirección fiscal" required error={fieldErrors['direccionFiscal']}>
              <input
                id="em-dir"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.direccionFiscal}
                onChange={(e) => setForm({ ...form, direccionFiscal: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field id="em-cp" label="C.P." error={fieldErrors['codigoPostal']}>
                <input
                  id="em-cp"
                  className={INPUT_CLASS}
                  disabled={!canEdit || saving}
                  value={form.codigoPostal}
                  onChange={(e) => setForm({ ...form, codigoPostal: e.target.value })}
                />
              </Field>
              <Field id="em-ciudad" label="Ciudad" required error={fieldErrors['ciudad']}>
                <input
                  id="em-ciudad"
                  className={INPUT_CLASS}
                  disabled={!canEdit || saving}
                  value={form.ciudad}
                  onChange={(e) => setForm({ ...form, ciudad: e.target.value })}
                />
              </Field>
              <Field id="em-pais" label="País (ISO-2)" required error={fieldErrors['pais']}>
                <input
                  id="em-pais"
                  maxLength={2}
                  className={INPUT_CLASS}
                  disabled={!canEdit || saving}
                  value={form.pais}
                  onChange={(e) => setForm({ ...form, pais: e.target.value.toUpperCase() })}
                />
              </Field>
            </div>
            <Field id="em-email" label="Correo de contacto" required error={fieldErrors['emailContacto']}>
              <input
                id="em-email"
                type="email"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.emailContacto}
                onChange={(e) => setForm({ ...form, emailContacto: e.target.value })}
              />
            </Field>
            <Field id="em-tel" label="Teléfono de contacto" error={fieldErrors['telefonoContacto']}>
              <input
                id="em-tel"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.telefonoContacto}
                onChange={(e) => setForm({ ...form, telefonoContacto: e.target.value })}
              />
            </Field>
          </div>

          <hr className="border-slate-200" />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="em-divisa" label="Divisa base (ISO-3)" required error={fieldErrors['divisaBase']}>
              <input
                id="em-divisa"
                maxLength={3}
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.divisaBase}
                onChange={(e) => setForm({ ...form, divisaBase: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field id="em-plazo" label="Plazo pago defecto (días)" required error={fieldErrors['plazoPagoDefectoDias']}>
              <input
                id="em-plazo"
                type="number"
                min={0}
                max={180}
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.plazoPagoDefectoDias}
                onChange={(e) => setForm({ ...form, plazoPagoDefectoDias: e.target.value })}
              />
            </Field>
            <Field id="em-umbral-imp" label={`Umbral aprobación (${form.divisaBase})`} required error={fieldErrors['umbralAprobacionImporteCents']}>
              <input
                id="em-umbral-imp"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.umbralAprobacionImporteEur}
                onChange={(e) => setForm({ ...form, umbralAprobacionImporteEur: e.target.value })}
              />
            </Field>
            <Field id="em-umbral-auto" label={`Umbral autoaprobación (${form.divisaBase})`} required error={fieldErrors['umbralAutoaprobacionCents']}>
              <input
                id="em-umbral-auto"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.umbralAutoaprobacionEur}
                onChange={(e) => setForm({ ...form, umbralAutoaprobacionEur: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="em-umbral-dto" label="Umbral descuento (%)" required error={fieldErrors['umbralAprobacionDescuentoBps']}>
              <input
                id="em-umbral-dto"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.umbralAprobacionDescuentoPct}
                onChange={(e) => setForm({ ...form, umbralAprobacionDescuentoPct: e.target.value })}
              />
            </Field>
            <Field
              id="em-cadencia"
              label="Cadencia recordatorios (días)"
              hint="Ej.: 0, -3, -1, 2"
              error={fieldErrors['parametrosGlobales.cadenciaRecordatoriosDias']}
            >
              <input
                id="em-cadencia"
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.cadenciaRecordatoriosCsv}
                onChange={(e) => setForm({ ...form, cadenciaRecordatoriosCsv: e.target.value })}
              />
            </Field>
            <Field id="em-ret-backups" label="Retención backups (días)" required error={fieldErrors['parametrosGlobales.retencionBackupsDias']}>
              <input
                id="em-ret-backups"
                type="number"
                min={1}
                max={365}
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.retencionBackupsDias}
                onChange={(e) => setForm({ ...form, retencionBackupsDias: e.target.value })}
              />
            </Field>
            <Field id="em-ret-inf" label="Retención informes tmp (h)" required error={fieldErrors['parametrosGlobales.retencionInformesTemporalesHoras']}>
              <input
                id="em-ret-inf"
                type="number"
                min={1}
                max={168}
                className={INPUT_CLASS}
                disabled={!canEdit || saving}
                value={form.retencionInformesTemporalesHoras}
                onChange={(e) => setForm({ ...form, retencionInformesTemporalesHoras: e.target.value })}
              />
            </Field>
          </div>

          <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-brand-700"
              disabled={!canEdit || saving}
              checked={form.apiExternaHabilitada}
              onChange={(e) => setForm({ ...form, apiExternaHabilitada: e.target.checked })}
            />
            <span>
              <strong className="font-medium text-slate-900">API Externa habilitada (`/api/v1/external/*`)</strong>
              <span className="block text-xs text-slate-500">
                Si se desactiva, todas las peticiones externas autenticas recibirán HTTP 503 de forma inmediata.
              </span>
            </span>
          </label>

          {canEdit && (
            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <p className="text-xs text-slate-500">
                Regla RB-30: nunca altera facturas ya emitidas ni condiciones pactadas por cliente.
              </p>
              <Button type="submit" busy={saving} busyLabel="Procesando...">
                Guardar configuración
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
