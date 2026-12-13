import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ForgotPasswordRequestSchema, type DevOutboxItem } from '../../../shared/schemas/auth';
import { fetchDevOutbox, requestPasswordReset } from '../../api/auth';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, Spinner } from '../../components/ui';
import AuthShell from './AuthShell';

function resetLinkOf(item: DevOutboxItem): string | null {
  const url = item.metadata?.['resetUrl'];
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url, window.location.origin);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/** Panel desplegable con la bandeja de salida simulada (solo entorno demo local). */
function DevOutboxPanel() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<DevOutboxItem[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems((await fetchDevOutbox()).items);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <section className="rounded-xl border border-dashed border-slate-300 bg-white/70 text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        Bandeja de salida simulada (Demo local)
        <span aria-hidden="true" className="text-slate-400">
          {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-200 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">Últimos correos «enviados» por InvoiceH. No se envía ningún correo real.</p>
            <Button variant="ghost" onClick={() => void load()} busy={loading} className="px-2 py-1 text-xs">
              Actualizar
            </Button>
          </div>
          {loading && items === null && (
            <p className="flex items-center gap-2 text-slate-500">
              <Spinner /> Cargando bandeja…
            </p>
          )}
          {error !== null && <Alert tone="error">{error.message}</Alert>}
          {items !== null && items.length === 0 && <p className="text-slate-500">La bandeja está vacía.</p>}
          {items !== null && items.length > 0 && (
            <ul className="space-y-2">
              {items.map((item) => {
                const link = resetLinkOf(item);
                return (
                  <li key={item.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="font-medium text-slate-900">{item.asunto}</p>
                    <p className="text-xs text-slate-500">
                      Para <span className="font-mono">{item.destinatario}</span> · {formatUtcInstant(item.createdAt).local}
                    </p>
                    {link !== null && (
                      <Link to={link} className="mt-2 inline-flex text-sm font-semibold text-brand-700 hover:underline">
                        Abrir enlace de restablecimiento →
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<ApiClientError | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setMessage(null);
    const parsed = ForgotPasswordRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setSubmitting(true);
    try {
      setMessage(await requestPasswordReset(parsed.data));
    } catch (caught) {
      const clientError = toClientError(caught);
      setFieldError(fieldErrorsFrom(clientError)['email']);
      setError(clientError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Recuperar contraseña"
      subtitle="Le enviaremos un enlace de un solo uso, válido durante 30 minutos."
      aside={<DevOutboxPanel />}
    >
      <form noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        {message !== null && <Alert tone="success">{message}</Alert>}
        {error !== null && <Alert tone="error">{error.message}</Alert>}
        <Field label="Correo corporativo" error={fieldError}>
          {(props) => (
            <input
              {...props}
              type="email"
              autoComplete="username"
              inputMode="email"
              placeholder="nombre@turbineh.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </Field>
        <Button type="submit" busy={submitting} busyLabel="Enviando…" className="w-full">
          Enviar enlace de recuperación
        </Button>
        <p className="text-center text-sm">
          <Link to="/login" className="font-medium text-brand-700 hover:underline">
            Volver a iniciar sesión
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
