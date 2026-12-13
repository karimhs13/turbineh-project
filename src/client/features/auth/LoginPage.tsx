import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { LoginRequestSchema } from '../../../shared/schemas/auth';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Field, INPUT_CLASS } from '../../components/ui';
import AuthShell from './AuthShell';

const DEMO_ACCOUNTS = [
  { rol: 'Superadministrador', email: 'superadmin@turbineh.com' },
  { rol: 'Administrador', email: 'admin@turbineh.com' },
  { rol: 'Lector', email: 'lector@turbineh.com' },
] as const;
const DEMO_PASSWORD = 'TurbineH!2026';

function formatWait(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? 'aproximadamente 1 minuto' : `aproximadamente ${minutes} minutos`;
}

export default function LoginPage() {
  const { login, sessionNotice, clearSessionNotice } = useAuth();
  const location = useLocation();
  const state: unknown = location.state;
  const passwordReset = state !== null && typeof state === 'object' && 'passwordReset' in state && state.passwordReset === true;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    clearSessionNotice();
    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!(key in errors)) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      await login(parsed.data);
      // La redirección la realiza <RedirectIfAuthenticated> al cambiar el estado de sesión.
    } catch (caught) {
      const clientError = toClientError(caught);
      setFieldErrors(fieldErrorsFrom(clientError));
      setError(clientError);
      setPassword('');
      setSubmitting(false);
    }
  };

  const retryAfter = error?.code === 'TOO_MANY_REQUESTS' ? error.details?.['retryAfterSeconds'] : undefined;

  return (
    <AuthShell
      title="Iniciar sesión"
      subtitle="Acceso exclusivo para personal de TurbineH con cuenta corporativa."
      aside={
        <section aria-labelledby="demo-credentials" className="rounded-xl border border-dashed border-slate-300 bg-white/70 p-4 text-sm">
          <h2 id="demo-credentials" className="font-semibold text-slate-800">
            Credenciales de demostración (entorno sintético)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Contraseña común: <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{DEMO_PASSWORD}</code>
          </p>
          <ul className="mt-3 space-y-1.5">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600">{account.rol}</span>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(DEMO_PASSWORD);
                    setFieldErrors({});
                  }}
                  className="rounded font-mono text-xs text-brand-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
                >
                  {account.email}
                </button>
              </li>
            ))}
          </ul>
        </section>
      }
    >
      <form noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        {passwordReset && error === null && (
          <Alert tone="success">Contraseña actualizada. Inicie sesión con su nueva contraseña.</Alert>
        )}
        {!passwordReset && sessionNotice !== null && error === null && <Alert tone="info">{sessionNotice}</Alert>}
        {error !== null && (
          <Alert tone={error.code === 'TOO_MANY_REQUESTS' ? 'warning' : 'error'} title={error.code === 'TOO_MANY_REQUESTS' ? 'Acceso bloqueado temporalmente' : 'No se pudo iniciar sesión'}>
            {error.message}
            {typeof retryAfter === 'number' && <> Podrá volver a intentarlo en {formatWait(retryAfter)}.</>}
          </Alert>
        )}

        <Field label="Correo corporativo" error={fieldErrors['email']}>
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

        <Field label="Contraseña" error={fieldErrors['password']}>
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </Field>

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">
            ¿Ha olvidado su contraseña?
          </Link>
        </div>

        <Button type="submit" busy={submitting} busyLabel="Accediendo…" className="w-full">
          Iniciar sesión
        </Button>
      </form>
    </AuthShell>
  );
}
