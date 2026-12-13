import type { AuthCredentials, AuthResult, IAuthProvider, ICredentialStore } from '../../domain/security/auth-provider';
import { verifyPassword } from './crypto';

/**
 * Hash ficticio con el mismo coste que uno real: cuando el correo no existe se verifica igualmente,
 * de modo que el tiempo de respuesta no revela qué cuentas existen (anti-enumeración por temporización).
 */
const DUMMY_HASH =
  'pbkdf2_sha256$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

/**
 * `IAuthProvider` basado en contraseña (NFR-44). Solo conoce el puerto `ICredentialStore`,
 * no el esquema de `usuarios`: añadir 2FA consistirá en otro proveedor que componga a este.
 */
export class PasswordAuthProvider implements IAuthProvider {
  readonly method = 'PASSWORD';

  constructor(
    private readonly credentials: ICredentialStore,
    private readonly verify: (password: string, hash: string) => Promise<boolean> = verifyPassword,
  ) {}

  async authenticate({ email, password }: AuthCredentials): Promise<AuthResult> {
    const credential = await this.credentials.findCredentialByEmail(email);
    if (!credential) {
      await this.verify(password, DUMMY_HASH);
      return { ok: false, reason: 'INVALID_CREDENTIALS' };
    }
    const valid = await this.verify(password, credential.secretHash);
    return valid ? { ok: true, usuarioId: credential.usuarioId } : { ok: false, reason: 'INVALID_CREDENTIALS' };
  }
}
