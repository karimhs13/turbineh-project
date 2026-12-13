import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  timingSafeEqualHex,
  verifyPassword,
} from '../../../src/infrastructure/security/crypto';

const HASH_FORMAT = /^pbkdf2_sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/;

describe('hashPassword / verifyPassword (PBKDF2-SHA256, Web Crypto)', () => {
  it('genera el formato pbkdf2_sha256$100000$<32hex>$<64hex> con sales distintas para la misma contraseña', async () => {
    const [a, b] = await Promise.all([hashPassword('TurbineH!2026'), hashPassword('TurbineH!2026')]);
    expect(a).toMatch(HASH_FORMAT);
    expect(b).toMatch(HASH_FORMAT);
    expect(a.split('$')[2]).not.toBe(b.split('$')[2]);
    expect(a).not.toBe(b);
  });

  it('verifica true con la contraseña correcta y false con otra', async () => {
    const stored = await hashPassword('Correcta2026A');
    expect(await verifyPassword('Correcta2026A', stored)).toBe(true);
    expect(await verifyPassword('correcta2026A', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  it('verifica los hashes precalculados del seed (TurbineH!2026)', async () => {
    const seedHash =
      'pbkdf2_sha256$100000$5e1fa0c3d2b8471a9c6e0f3b7d2a8c41$04d1ad81b276c8f0baddf8bb5eb6972211e177606f6b05c32f8c27227bd86c68';
    expect(await verifyPassword('TurbineH!2026', seedHash)).toBe(true);
    expect(await verifyPassword('TurbineH!2025', seedHash)).toBe(false);
  });

  it('false con hash corrupto o algoritmo desconocido (sin lanzar)', async () => {
    const stored = await hashPassword('Correcta2026A');
    const [, iterations, salt, hash] = stored.split('$') as [string, string, string, string];
    const corrupted = [
      'texto-plano',
      '',
      `bcrypt$${iterations}$${salt}$${hash}`,
      `pbkdf2_sha256$abc$${salt}$${hash}`,
      `pbkdf2_sha256$0$${salt}$${hash}`,
      `pbkdf2_sha256$200000$${salt}$${hash}`,
      `pbkdf2_sha256$${iterations}$zz${salt.slice(2)}$${hash}`,
      `pbkdf2_sha256$${iterations}$${salt}$${hash.slice(0, 63)}`,
      `pbkdf2_sha256$${iterations}$${salt}$${hash}$extra`,
      `pbkdf2_sha256$${iterations}$${salt}$${hash.slice(0, 63)}${hash.endsWith('0') ? '1' : '0'}`,
    ];
    for (const value of corrupted) {
      await expect(verifyPassword('Correcta2026A', value)).resolves.toBe(false);
    }
  });
});

describe('timingSafeEqualHex', () => {
  it('true para cadenas iguales; false para distinta longitud o distinto contenido', () => {
    expect(timingSafeEqualHex('a1b2c3', 'a1b2c3')).toBe(true);
    expect(timingSafeEqualHex('', '')).toBe(true);
    expect(timingSafeEqualHex('a1b2c3', 'a1b2c')).toBe(false);
    expect(timingSafeEqualHex('a1b2c3', 'a1b2c4')).toBe(false);
    expect(timingSafeEqualHex('00', 'ff')).toBe(false);
  });
});

describe('generateOpaqueToken / sha256Hex', () => {
  it('token de 32 bytes en base64url (43 caracteres) y distinto en cada llamada', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('sha256Hex produce el digest conocido de «abc»', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
