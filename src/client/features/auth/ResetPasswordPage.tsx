import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PASSWORD_RULES, ResetPasswordRequestSchema } from '../../../shared/schemas/auth';
import { resetPassword } from '../../api/auth';
import { toClientError, type ApiClientError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Field, INPUT_CLASS } from '../../components/ui';
import AuthShell from './AuthShell';

export function PasswordChecklist({ value }: { value: string }) {
  return (
    <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Requisitos de la contraseña">
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(value);
        return (
          <li key={rule.id} className={ok ? 'text-emerald-700' : 'text-slate-500'}>
            <span aria-hidden="true">{ok ? '✓' : '○'}</span> {rule.label}
            <span className="sr-only">{ok ? ' (cumplido)' : ' (pendiente)'}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const { logout, status } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const errors: Record<string, string> = {};
    const parsed = ResetPasswordRequestSchema.safeParse({ token, newPassword: password });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!(key in errors)) errors[key] = issue.message;
      }
    }
    if (confirm !== password) errors['confirm'] = 'Las contraseñas no coinciden.';
    setFieldErrors(errors);
    if (!parsed.success || errors['confirm'] !== undefined) return;

    setSubmitting(true);
    try {
      await resetPassword(parsed.data);
      // El servidor revoca todas las sesiones del usuario; cerramos también el estado local sin pisar el aviso de éxito.
      if (status === 'authenticated') await logout(null);
      navigate('/login', { replace: true, state: { passwordReset: true } });
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  if (token.length === 0) {
    return (
      <AuthShell title="Enlace no válido">
        <Alert tone="error">El enlace de recuperación no es válido. Solicite uno nuevo.</Alert>
        <p className="mt-4 text-center text-sm">
          <Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">
            Solicitar un nuevo enlace
          </Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Establecer nueva contraseña" subtitle="Al confirmar, se cerrarán todas sus sesiones abiertas.">
      <form noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" title="No se pudo cambiar la contraseña">
            {error.message}{' '}
            {error.code === 'UNPROCESSABLE_ENTITY' && (
              <Link to="/forgot-password" className="font-semibold underline">
                Solicitar un nuevo enlace
              </Link>
            )}
          </Alert>
        )}
        {fieldErrors['token'] !== undefined && <Alert tone="error">{fieldErrors['token']}</Alert>}
        <Field label="Nueva contraseña" error={fieldErrors['newPassword']} hint={<PasswordChecklist value={password} />}>
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </Field>
        <Field label="Repita la contraseña" error={fieldErrors['confirm']}>
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </Field>
        <Button type="submit" busy={submitting} busyLabel="Guardando…" className="w-full">
          Cambiar contraseña
        </Button>
      </form>
    </AuthShell>
  );
}
