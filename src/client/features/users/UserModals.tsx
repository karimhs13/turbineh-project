import { useState, type FormEvent } from 'react';
import type { Rol, UserPublic } from '../../../shared/schemas/auth';
import { RolSchema } from '../../../shared/schemas/auth';
import { CreateUserRequestSchema, UpdateUserRequestSchema, UserStatusChangeRequestSchema } from '../../../shared/schemas/users';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { createUser, deactivateUser, reactivateUser, updateUser } from '../../api/users';
import { ROLE_LABELS } from '../../auth/AuthContext';
import { Alert, Button, Field, INPUT_CLASS, Modal } from '../../components/ui';
import { PasswordChecklist } from '../auth/ResetPasswordPage';

function issuesToFieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

function RoleSelect({
  value,
  onChange,
  canManageSuperadmin,
  props,
}: {
  value: Rol;
  onChange: (rol: Rol) => void;
  canManageSuperadmin: boolean;
  props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined };
}) {
  return (
    <select {...props} value={value} onChange={(event) => onChange(RolSchema.parse(event.target.value))} className={INPUT_CLASS}>
      {RolSchema.options.map((rol) => (
        <option key={rol} value={rol} disabled={rol === 'SUPERADMINISTRADOR' && !canManageSuperadmin}>
          {ROLE_LABELS[rol]}
          {rol === 'SUPERADMINISTRADOR' && !canManageSuperadmin ? ' (requiere Superadministrador)' : ''}
        </option>
      ))}
    </select>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Alta de usuario
 * ---------------------------------------------------------------------------------------------- */

export function CreateUserModal({
  canManageSuperadmin,
  onClose,
  onCreated,
}: {
  canManageSuperadmin: boolean;
  onClose: () => void;
  onCreated: (user: UserPublic) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol>('LECTOR');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const parsed = CreateUserRequestSchema.safeParse({ nombre, email, rol, password });
    if (!parsed.success) {
      setFieldErrors(issuesToFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      onCreated(await createUser(parsed.data));
    } catch (caught) {
      const clientError = toClientError(caught);
      setFieldErrors(fieldErrorsFrom(clientError));
      setError(clientError);
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Nuevo usuario"
      description="Solo cuentas corporativas @turbineh.com. El usuario podrá cambiar la contraseña desde «¿Ha olvidado su contraseña?»."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="create-user-form" busy={submitting} busyLabel="Creando…">
            Crear usuario
          </Button>
        </>
      }
    >
      <form id="create-user-form" noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        {error !== null && <Alert tone="error">{error.message}</Alert>}
        <Field label="Nombre completo" error={fieldErrors['nombre']}>
          {(props) => <input {...props} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} autoComplete="off" />}
        </Field>
        <Field label="Correo corporativo" error={fieldErrors['email']}>
          {(props) => (
            <input
              {...props}
              type="email"
              inputMode="email"
              placeholder="nombre@turbineh.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT_CLASS}
              autoComplete="off"
            />
          )}
        </Field>
        <Field label="Rol" error={fieldErrors['rol']}>
          {(props) => <RoleSelect value={rol} onChange={setRol} canManageSuperadmin={canManageSuperadmin} props={props} />}
        </Field>
        <Field label="Contraseña inicial" error={fieldErrors['password']} hint={<PasswordChecklist value={password} />}>
          {(props) => (
            <input {...props} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT_CLASS} />
          )}
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Edición (nombre / rol) con concurrencia optimista
 * ---------------------------------------------------------------------------------------------- */

export function EditUserModal({
  user,
  canManageSuperadmin,
  onClose,
  onSaved,
  onReload,
}: {
  user: UserPublic;
  canManageSuperadmin: boolean;
  onClose: () => void;
  onSaved: (user: UserPublic) => void;
  onReload: () => void;
}) {
  const [nombre, setNombre] = useState(user.nombre);
  const [rol, setRol] = useState<Rol>(user.rol);
  const [motivo, setMotivo] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const parsed = UpdateUserRequestSchema.safeParse({
      ...(nombre.trim() !== user.nombre ? { nombre } : {}),
      ...(rol !== user.rol ? { rol } : {}),
      ...(motivo.trim().length > 0 ? { motivo } : {}),
      version: user.version,
    });
    if (!parsed.success) {
      const noChanges = nombre.trim() === user.nombre && rol === user.rol;
      setFieldErrors(noChanges ? { form: 'No hay cambios que guardar.' } : issuesToFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      onSaved(await updateUser(user.id, parsed.data));
    } catch (caught) {
      const clientError = toClientError(caught);
      setFieldErrors(fieldErrorsFrom(clientError));
      setError(clientError);
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={`Editar usuario · ${user.email}`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-user-form" busy={submitting} busyLabel="Guardando…" disabled={error?.code === 'CONFLICT'}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <form id="edit-user-form" noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        {error !== null && error.code === 'CONFLICT' ? (
          <Alert
            tone="warning"
            title="Conflicto de edición"
            action={
              <Button variant="secondary" onClick={onReload} className="shrink-0">
                Recargar datos
              </Button>
            }
          >
            {error.message}
          </Alert>
        ) : (
          error !== null && <Alert tone="error">{error.message}</Alert>
        )}
        {fieldErrors['form'] !== undefined && <Alert tone="info">{fieldErrors['form']}</Alert>}
        <Field label="Nombre completo" error={fieldErrors['nombre']}>
          {(props) => <input {...props} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} autoComplete="off" />}
        </Field>
        <Field label="Rol" error={fieldErrors['rol']}>
          {(props) => <RoleSelect value={rol} onChange={setRol} canManageSuperadmin={canManageSuperadmin} props={props} />}
        </Field>
        <Field label="Motivo del cambio (opcional)" error={fieldErrors['motivo']}>
          {(props) => (
            <textarea {...props} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} placeholder="Queda registrado en la auditoría" />
          )}
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Desactivación / reactivación con confirmación explícita y motivo obligatorio
 * ---------------------------------------------------------------------------------------------- */

export function StatusChangeModal({
  user,
  mode,
  onClose,
  onDone,
  onReload,
}: {
  user: UserPublic;
  mode: 'deactivate' | 'reactivate';
  onClose: () => void;
  onDone: (user: UserPublic) => void;
  onReload: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const deactivating = mode === 'deactivate';

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const parsed = UserStatusChangeRequestSchema.safeParse({ motivo, version: user.version });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setSubmitting(true);
    try {
      onDone(deactivating ? await deactivateUser(user.id, parsed.data) : await reactivateUser(user.id, parsed.data));
    } catch (caught) {
      const clientError = toClientError(caught);
      setFieldError(fieldErrorsFrom(clientError)['motivo']);
      setError(clientError);
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={deactivating ? 'Desactivar usuario' : 'Reactivar usuario'}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="status-change-form"
            variant={deactivating ? 'danger' : 'primary'}
            busy={submitting}
            busyLabel={deactivating ? 'Desactivando…' : 'Reactivando…'}
            disabled={error?.code === 'CONFLICT'}
          >
            {deactivating ? 'Sí, desactivar cuenta' : 'Sí, reactivar cuenta'}
          </Button>
        </>
      }
    >
      <form id="status-change-form" noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
        <p className="text-sm text-slate-700">
          {deactivating ? (
            <>
              ¿Confirma que desea desactivar la cuenta de <strong>{user.nombre}</strong> ({user.email})? Se cerrarán inmediatamente todas sus
              sesiones abiertas. La cuenta no se borra y su historial de auditoría se conserva.
            </>
          ) : (
            <>
              ¿Confirma que desea reactivar la cuenta de <strong>{user.nombre}</strong> ({user.email})? Podrá volver a iniciar sesión y se
              limpiarán los bloqueos por intentos fallidos.
            </>
          )}
        </p>
        {error !== null && error.code === 'CONFLICT' ? (
          <Alert
            tone="warning"
            title="Conflicto de edición"
            action={
              <Button variant="secondary" onClick={onReload} className="shrink-0">
                Recargar datos
              </Button>
            }
          >
            {error.message}
          </Alert>
        ) : (
          error !== null && <Alert tone="error">{error.message}</Alert>
        )}
        <Field label="Motivo (obligatorio)" error={fieldError} hint="Mínimo 5 caracteres. Queda registrado en la auditoría.">
          {(props) => <textarea {...props} rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
