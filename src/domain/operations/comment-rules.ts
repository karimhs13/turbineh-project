import type { TipoComentario } from '../../shared/operations';
import type { RolNombre } from '../security/roles';

/**
 * Reglas puras para `ComentarioInterno`, visibilidad diferenciada (`FR-39`),
 * `@menciones` deterministas (`FR-84`) y aislamiento frente al cliente (`RB-32`).
 */

const CORPORATE_MENTION_REGEX = /@([a-z0-9._%+-]+@turbineh\.com)\b/gi;

export interface MentionCandidateUser {
  usuarioId: string;
  email: string;
  nombre: string;
  rol: RolNombre;
  activo: boolean;
  hasClientAccess: boolean;
}

/**
 * Extrae correos corporativos `@turbineh.com` precedidos por `@` (case-insensitive, deduplicados).
 * Ignora correos de dominios externos.
 */
export function extractMentionEmails(contenido: string): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const match of contenido.matchAll(CORPORATE_MENTION_REGEX)) {
    const email = match[1]?.toLowerCase();
    if (email !== undefined && !seen.has(email)) {
      seen.add(email);
      emails.push(email);
    }
  }
  return emails;
}

/** Determina si un usuario puede visualizar un comentario dado su tipo (`FR-39`). */
export function canViewComment(tipo: TipoComentario, canReadRestricted: boolean): boolean {
  if (tipo === 'RESTRINGIDO') return canReadRestricted;
  return true;
}

/**
 * Filtra los destinatarios autorizados a recibir notificación por `@mención` (`FR-39`, `FR-84`):
 * - Excluye usuarios inactivos y al propio autor.
 * - Si el comentario es `RESTRINGIDO`: solo `ADMINISTRADOR` y `SUPERADMINISTRADOR` (jamás `LECTOR`).
 * - Si el comentario es `OPERATIVO`: `ADMIN+` o `LECTOR` con acceso vigente a la cartera del cliente.
 */
export function filterMentionRecipients(
  tipo: TipoComentario,
  authorUsuarioId: string,
  candidates: readonly MentionCandidateUser[],
): MentionCandidateUser[] {
  const seen = new Set<string>();
  const result: MentionCandidateUser[] = [];

  for (const user of candidates) {
    if (!user.activo) continue;
    if (user.usuarioId === authorUsuarioId) continue;
    if (seen.has(user.usuarioId)) continue;

    const isAdmin = user.rol === 'ADMINISTRADOR' || user.rol === 'SUPERADMINISTRADOR';
    if (tipo === 'RESTRINGIDO') {
      if (!isAdmin) continue;
    } else if (!isAdmin && !user.hasClientAccess) {
      continue;
    }

    seen.add(user.usuarioId);
    result.push(user);
  }

  return result;
}
