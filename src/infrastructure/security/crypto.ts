/**
 * Criptografía 100 % Web Crypto API (compatible con el isolate V8 de Workers y con Node ≥ 20).
 * Prohibido `node:crypto`, `bcrypt` o `argon2` (CLAUDE.md §3).
 *
 * Formato de hash: `pbkdf2_sha256$<iteraciones>$<sal hex 32>$<hash hex 64>`.
 */

export const PBKDF2_ALGORITHM_ID = 'pbkdf2_sha256';
/** Iteraciones exigidas por la especificación (también el máximo admitido por Workers). */
export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_BITS = 256;
const HEX_PATTERN = /^[0-9a-f]+$/;

const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derivePbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, DERIVED_BITS);
  return bytesToHex(new Uint8Array(bits));
}

/** Hash PBKDF2-SHA256 con sal aleatoria de 16 bytes (`crypto.getRandomValues`). */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(SALT_BYTES)));
  const hash = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_ALGORITHM_ID}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hash}`;
}

/** Comparación en tiempo constante de dos cadenas hexadecimales (sin cortocircuito por contenido). */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifica una contraseña contra un hash almacenado. Devuelve `false` (nunca lanza) ante
 * contraseña distinta, hash corrupto, algoritmo desconocido o parámetros fuera de rango.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4) return false;
  const [algorithm, iterationsText, saltHex, hashHex] = parts as [string, string, string, string];
  if (algorithm !== PBKDF2_ALGORITHM_ID) return false;
  if (!/^\d+$/.test(iterationsText)) return false;
  const iterations = Number(iterationsText);
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  if (saltHex.length !== SALT_BYTES * 2 || !HEX_PATTERN.test(saltHex)) return false;
  if (hashHex.length !== DERIVED_BITS / 4 || !HEX_PATTERN.test(hashHex)) return false;
  try {
    const candidate = await derivePbkdf2(password, hexToBytes(saltHex), iterations);
    return timingSafeEqualHex(candidate, hashHex);
  } catch {
    return false;
  }
}

/** Token opaco de `byteLength` bytes aleatorios codificado en base64url (sin relleno). */
export function generateOpaqueToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** SHA-256 hexadecimal (64 caracteres) de una cadena UTF-8. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

/** Adaptador de las primitivas anteriores a los puertos `IPasswordHasher` + `ITokenService`. */
export const webCryptoSecurity = {
  hashPassword,
  generateOpaqueToken: (): string => generateOpaqueToken(32),
  sha256Hex,
};
