import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deriveAccountingPeriodRange,
  findBlockingClosedPeriod,
  isBusinessDateInPeriod,
} from '../../src/domain/governance/accounting-period';
import { parseClientsCsv } from '../../src/domain/governance/csv-client-parser';
import {
  buildAnonymizedClientFields,
  buildAnonymizedContactFields,
  evaluateGdprImpact,
} from '../../src/domain/governance/gdpr-rules';
import { PaqueteGestoriaBuilder } from '../../src/domain/governance/paquete-gestoria-builder';
import { sanitizeAuditPayload } from '../../src/domain/security/audit-actions';
import {
  ConfiguracionEmisorCache,
  type EmitterConfigRecord,
} from '../../src/infrastructure/cache/configuracion-emisor-cache';
import { generateGestoriaSummaryPdf } from '../../src/infrastructure/pdf/gestoria-summary-pdf';
import { parseBusinessDate } from '../../src/shared/datetime';
import { UnprocessableEntityError, ValidationError } from '../../src/shared/errors';

function makeEmitterConfig(overrides: Partial<EmitterConfigRecord> = {}): EmitterConfigRecord {
  return {
    id: 'default',
    nombreEmpresa: 'TurbineH S.L.',
    identificacionFiscal: 'B-29000000',
    direccionFiscal: 'Calle de la Turbina 1',
    codigoPostal: '29001',
    ciudad: 'Málaga',
    pais: 'ES',
    divisaBase: 'EUR',
    emailContacto: 'facturacion@turbineh.com',
    telefonoContacto: '+34952000000',
    plazoPagoDefectoDias: 30,
    umbralAprobacionImporteCents: 500_000,
    umbralAprobacionDescuentoBps: 1500,
    umbralAutoaprobacionCents: 50_000,
    parametrosGlobales: {
      cadenciaRecordatoriosDias: [0, -3, -1, 2],
      retencionBackupsDias: 30,
      retencionInformesTemporalesHoras: 24,
      apiExternaHabilitada: true,
    },
    version: 1,
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

/** Extrae el listado de nombres de archivo y contenidos desde un ZIP STORE generado por `ZipArchiveBuilder`. */
function parseStoreZipEntries(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 30 <= zip.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(zip.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    entries.set(name, zip.subarray(dataStart, dataStart + compressedSize));
    offset = dataStart + compressedSize;
  }
  return entries;
}

describe('SLICE-12 (1) — Caché Singleton acotada al isolate (ConfiguracionEmisorCache)', () => {
  beforeEach(() => {
    ConfiguracionEmisorCache.resetInstanceForTests();
  });

  it('primera lectura llama al loader (misses=1), segunda dentro del TTL devuelve caché (hits=1)', async () => {
    const cache = ConfiguracionEmisorCache.getInstance();
    expect(ConfiguracionEmisorCache.getInstance()).toBe(cache);

    const loader = vi.fn(async () => makeEmitterConfig());
    const t0 = 1_700_000_000_000;

    const first = await cache.get(loader, t0);
    expect(first?.nombreEmpresa).toBe('TurbineH S.L.');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.getStats()).toEqual({ hits: 0, misses: 1, cached: true });

    const second = await cache.get(loader, t0 + 30_000);
    expect(second).toBe(first);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.getStats()).toEqual({ hits: 1, misses: 1, cached: true });
  });

  it('tras invalidate() recarga desde loader (misses=2) y tras expirar TTL (+61s) recarga automáticamente', async () => {
    const cache = ConfiguracionEmisorCache.getInstance();
    let version = 1;
    const loader = vi.fn(async () => makeEmitterConfig({ version }));
    const t0 = 1_700_000_000_000;

    await cache.get(loader, t0);
    version = 2;
    cache.invalidate();
    expect(cache.getStats().cached).toBe(false);

    const reloaded = await cache.get(loader, t0 + 1_000);
    expect(reloaded?.version).toBe(2);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(cache.getStats()).toEqual({ hits: 0, misses: 2, cached: true });

    version = 3;
    const afterTtl = await cache.get(loader, t0 + 1_000 + 61_000);
    expect(afterTtl?.version).toBe(3);
    expect(loader).toHaveBeenCalledTimes(3);
    expect(cache.getStats()).toEqual({ hits: 0, misses: 3, cached: true });
  });
});

describe('SLICE-12 (2) — Periodos Contables (accounting-period.ts)', () => {
  it('deriva fechas exactas para meses normales, años bisiestos y trimestres', () => {
    expect(deriveAccountingPeriodRange('MENSUAL', '2026-02')).toEqual({
      tipoPeriodo: 'MENSUAL',
      codigoPeriodo: '2026-02',
      fechaInicio: '2026-02-01',
      fechaFin: '2026-02-28',
    });
    expect(deriveAccountingPeriodRange('MENSUAL', '2028-02')).toEqual({
      tipoPeriodo: 'MENSUAL',
      codigoPeriodo: '2028-02',
      fechaInicio: '2028-02-01',
      fechaFin: '2028-02-29',
    });
    expect(deriveAccountingPeriodRange('TRIMESTRAL', '2026-Q1')).toEqual({
      tipoPeriodo: 'TRIMESTRAL',
      codigoPeriodo: '2026-Q1',
      fechaInicio: '2026-01-01',
      fechaFin: '2026-03-31',
    });
    expect(deriveAccountingPeriodRange('TRIMESTRAL', '2026-Q4')).toEqual({
      tipoPeriodo: 'TRIMESTRAL',
      codigoPeriodo: '2026-Q4',
      fechaInicio: '2026-10-01',
      fechaFin: '2026-12-31',
    });
  });

  it('rechaza códigos malformados (2026-13, 2026-Q5, 2026-00)', () => {
    expect(() => deriveAccountingPeriodRange('MENSUAL', '2026-13')).toThrow(ValidationError);
    expect(() => deriveAccountingPeriodRange('MENSUAL', '2026-00')).toThrow(ValidationError);
    expect(() => deriveAccountingPeriodRange('TRIMESTRAL', '2026-Q5')).toThrow(ValidationError);
    expect(() => deriveAccountingPeriodRange('TRIMESTRAL', '2026-Q0')).toThrow(ValidationError);
  });

  it('valida inclusión exacta en bordes y exclusión fuera de rango', () => {
    const periodo = {
      id: 'per-2026-09',
      codigoPeriodo: '2026-09',
      fechaInicio: parseBusinessDate('2026-09-01'),
      fechaFin: parseBusinessDate('2026-09-30'),
      estado: 'CERRADO' as const,
    };
    expect(isBusinessDateInPeriod(parseBusinessDate('2026-08-31'), periodo)).toBe(false);
    expect(isBusinessDateInPeriod(parseBusinessDate('2026-09-01'), periodo)).toBe(true);
    expect(isBusinessDateInPeriod(parseBusinessDate('2026-09-15'), periodo)).toBe(true);
    expect(isBusinessDateInPeriod(parseBusinessDate('2026-09-30'), periodo)).toBe(true);
    expect(isBusinessDateInPeriod(parseBusinessDate('2026-10-01'), periodo)).toBe(false);

    expect(findBlockingClosedPeriod(parseBusinessDate('2026-09-15'), [periodo])?.id).toBe('per-2026-09');
    expect(findBlockingClosedPeriod(parseBusinessDate('2026-10-01'), [periodo])).toBeNull();
  });
});

describe('SLICE-12 (3) — PaqueteGestoriaBuilder + ZipArchiveBuilder', () => {
  it('lanza error controlado (422) si falta periodo o emisor', async () => {
    await expect(new PaqueteGestoriaBuilder().build('2026-12-10T10:00:00.000Z')).rejects.toThrow(
      UnprocessableEntityError,
    );
    await expect(
      new PaqueteGestoriaBuilder()
        .setPeriodo(
          { id: 'per-2026-10', codigoPeriodo: '2026-10', fechaInicio: '2026-10-01', fechaFin: '2026-10-31' },
          1,
        )
        .build('2026-12-10T10:00:00.000Z'),
    ).rejects.toThrow(UnprocessableEntityError);
  });

  it('construye ZIP válido (PK\\x03\\x04 .. PK\\x05\\x06) con 5 ficheros, CSVs BOM UTF-8 escapados, totales al céntimo y SHA-256 en manifest.json', async () => {
    const periodo = {
      id: 'per-2026-10',
      codigoPeriodo: '2026-10',
      fechaInicio: '2026-10-01',
      fechaFin: '2026-10-31',
    };
    const emisor = {
      nombreEmpresa: 'TurbineH S.L.',
      identificacionFiscal: 'B-29000000',
      divisaBase: 'EUR',
    };
    const facturas = [
      {
        id: 'fac-1',
        numeroFactura: 'FAC-2026-000010',
        tipo: 'PUNTUAL',
        estado: 'PAGADA',
        fechaEmision: '2026-10-05',
        fechaVencimiento: '2026-11-04',
        clienteId: 'cli-1',
        clienteNombre: 'Energía "Sol", S.L.\nMálaga',
        clienteIdFiscal: 'B-29000101',
        categoriaNombre: 'Mantenimiento',
        divisa: 'EUR',
        baseImponibleCents: 10_000,
        totalImpuestosCents: 2_100,
        importeTotalCents: 12_100,
        saldoPendienteCents: 0,
        monedaBase: 'EUR',
        importeTotalMonedaBaseCents: 12_100,
      },
      {
        id: 'fac-2',
        numeroFactura: 'FAC-2026-000011',
        tipo: 'RECURRENTE',
        estado: 'EMITIDA',
        fechaEmision: '2026-10-10',
        fechaVencimiento: '2026-11-09',
        clienteId: 'cli-2',
        clienteNombre: 'Alba Logística',
        clienteIdFiscal: 'A-28000202',
        categoriaNombre: 'Cuota',
        divisa: 'EUR',
        baseImponibleCents: 20_000,
        totalImpuestosCents: 4_200,
        importeTotalCents: 24_200,
        saldoPendienteCents: 24_200,
        monedaBase: 'EUR',
        importeTotalMonedaBaseCents: 24_200,
      },
    ];
    const cobros = [
      {
        id: 'cob-1',
        referenciaTransaccion: 'TX-100',
        origenPago: 'BANK_TRANSFER',
        fechaCobro: '2026-10-12',
        clienteNombre: 'Energía "Sol", S.L.',
        facturaNumero: 'FAC-2026-000010',
        divisa: 'EUR',
        importeAplicadoCents: 12_100,
        monedaBase: 'EUR',
        importeAplicadoMonedaBaseCents: 12_100,
        estado: 'ACTIVA',
      },
    ];

    const pdfBytes = await generateGestoriaSummaryPdf({
      periodo,
      version: 1,
      emisor,
      generatedAtUtc: '2026-11-01T10:00:00.000Z',
      facturas,
      rectificativas: [],
      cobros,
    });

    const built = await new PaqueteGestoriaBuilder()
      .setPeriodo(periodo, 1)
      .setEmisor(emisor)
      .setFormato('ZIP_COMPLETO')
      .withFacturas(facturas)
      .withRectificativas([])
      .withCobros(cobros)
      .withResumenPdf(pdfBytes)
      .build('2026-11-01T10:00:00.000Z');

    // Totales exactos al céntimo
    expect(built.totales.importeFacturadoBaseCents).toBe(36_300);
    expect(built.totales.importeCobradoBaseCents).toBe(12_100);
    expect(built.totales.totalFacturas).toBe(2);
    expect(built.totales.totalCobros).toBe(1);

    // Firma ZIP local header PK\x03\x04 y End of Central Directory PK\x05\x06
    expect(built.zipBytes[0]).toBe(0x50);
    expect(built.zipBytes[1]).toBe(0x4b);
    expect(built.zipBytes[2]).toBe(0x03);
    expect(built.zipBytes[3]).toBe(0x04);
    const eocdOffset = built.zipBytes.byteLength - 22;
    expect(built.zipBytes[eocdOffset]).toBe(0x50);
    expect(built.zipBytes[eocdOffset + 1]).toBe(0x4b);
    expect(built.zipBytes[eocdOffset + 2]).toBe(0x05);
    expect(built.zipBytes[eocdOffset + 3]).toBe(0x06);

    const entries = parseStoreZipEntries(built.zipBytes);
    expect([...entries.keys()].sort()).toEqual([
      'cobros.csv',
      'facturas.csv',
      'manifest.json',
      'rectificativas.csv',
      'resumen_gestoria.pdf',
    ]);

    // BOM UTF-8 y escapado RFC-4180 (comillas dobles, comas, saltos de línea y tildes)
    const facturasCsvBytes = entries.get('facturas.csv')!;
    expect(facturasCsvBytes[0]).toBe(0xef);
    expect(facturasCsvBytes[1]).toBe(0xbb);
    expect(facturasCsvBytes[2]).toBe(0xbf);
    const facturasCsvText = new TextDecoder().decode(facturasCsvBytes);
    expect(facturasCsvText).toContain('"Energía ""Sol"", S.L.\nMálaga"');
    expect(facturasCsvText).toContain('121.00');

    // Validar manifest.json con SHA-256 reales
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')!)) as {
      archivos: Array<{ nombre: string; sha256: string }>;
    };
    expect(manifest.archivos).toHaveLength(4);
    for (const fileInfo of manifest.archivos) {
      expect(fileInfo.sha256).toMatch(/^[0-9a-f]{64}$/);
      const raw = entries.get(fileInfo.nombre)!;
      const copy = new Uint8Array(raw.byteLength);
      copy.set(raw);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      const expectedHex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(fileInfo.sha256).toBe(expectedHex);
    }
  });
});

describe('SLICE-12 (4) — Parser CSV de clientes (csv-client-parser.ts)', () => {
  it('autodetecta separador ";" y campos entrecomillados con comas internas, aislando errores por fila (NFR-43)', () => {
    const csv = [
      'Nombre Comercial;Industria;Ciudad;País;NIF;Razón Social;Dirección Fiscal;Divisa;Nombre Contacto;Email Contacto',
      '"Solar, Norte S.L.";Energía;Málaga;ES;B-11111111;"Solar, Norte S.L.";Calle A 1;EUR;Ana;ana@solar.example',
      'Viento Este S.A.;Energía;Valencia;ES;A-22222222;Viento Este S.A.;Calle B 2;EUR;Luis;luis@viento.example',
      'Costa Sur S.L.;Logística;Cádiz;ES;B-33333333;Costa Sur S.L.;Calle C 3;EUR;Eva;eva@costa.example',
      'Sin NIF S.L.;Servicios;Madrid;ES;;Sin NIF S.L.;Calle D 4;EUR;Juan;juan@sinnif.example',
      'Mal Email S.L.;Servicios;Bilbao;ES;B-55555555;Mal Email S.L.;Calle E 5;EUR;Pepe;correo-invalido',
    ].join('\n');

    const res = parseClientsCsv({ csvText: csv, delimiter: 'auto' });
    expect(res.delimiter).toBe(';');
    expect(res.totalFilas).toBe(5);
    expect(res.filasValidas).toBe(3);
    expect(res.filasErroneas).toBe(2);
    expect(res.rows[0]?.datos?.nombre).toBe('Solar, Norte S.L.');
    expect(res.rows[3]?.estado).toBe('ERROR');
    expect(res.rows[3]?.rowNumber).toBe(5);
    expect(res.rows[4]?.estado).toBe('ERROR');
    expect(res.rows[4]?.rowNumber).toBe(6);
  });

  it('detecta duplicados intra-archivo por idFiscalNormalizado ignorando guiones, espacios y mayúsculas (RB-19)', () => {
    const csv = [
      'company,city,country,tax_id,address,currency',
      'Empresa Uno,Madrid,ES,b-9988.7766,Calle 1,EUR',
      'Empresa Dos,Sevilla,ES,B 99887766,Calle 2,EUR',
    ].join('\n');

    const res = parseClientsCsv({ csvText: csv });
    expect(res.delimiter).toBe(',');
    expect(res.filasValidas).toBe(1);
    expect(res.filasDuplicadas).toBe(1);
    expect(res.rows[1]?.estado).toBe('ADVERTENCIA_DUPLICADO');
    expect(res.rows[1]?.duplicadoEnArchivoFila).toBe(2);
  });
});

describe('SLICE-12 (5) — Reglas RGPD CU-54 (gdpr-rules.ts)', () => {
  it('CONTACTO_EN_CLIENTE con 2 empresas preserva ficha global (vinculosAjenosPreservados=1)', () => {
    const impact = evaluateGdprImpact({
      alcance: 'CONTACTO_EN_CLIENTE',
      clienteId: 'cli-a',
      clienteNombre: 'Empresa A',
      personaContactoId: 'per-1',
      personaContactoNombre: 'Marta',
      deudaPendienteCents: 0,
      facturasConDeudaCount: 0,
      facturasPreservadasCount: 2,
      documentosPdfPreservadosCount: 2,
      otherActiveCompanyLinks: [{ clienteId: 'cli-b', clienteNombre: 'Empresa B' }],
      exclusiveClientContactCount: 0,
      sharedClientContactCount: 1,
      activeSubscriptionsCount: 0,
    });
    expect(impact.anonymizeGlobalContact).toBe(false);
    expect(impact.vinculosAjenosPreservados).toBe(1);
  });

  it('CONTACTO_EN_CLIENTE con 1 sola empresa anonimiza ficha global con dominio .invalid', () => {
    const impact = evaluateGdprImpact({
      alcance: 'CONTACTO_EN_CLIENTE',
      clienteId: 'cli-a',
      clienteNombre: 'Empresa A',
      personaContactoId: 'per-12345678',
      personaContactoNombre: 'Diego',
      deudaPendienteCents: 0,
      facturasConDeudaCount: 0,
      facturasPreservadasCount: 1,
      documentosPdfPreservadosCount: 1,
      otherActiveCompanyLinks: [],
      exclusiveClientContactCount: 1,
      sharedClientContactCount: 0,
      activeSubscriptionsCount: 0,
    });
    expect(impact.anonymizeGlobalContact).toBe(true);
    const anon = buildAnonymizedContactFields('per-12345678', '2026-12-11T10:00:00.000Z');
    expect(anon.email.endsWith('.invalid')).toBe(true);
    expect(anon.telefono).toBeNull();
    expect(anon.activo).toBe(false);
  });

  it('el email anonimizado es único por persona aunque los ids compartan prefijo (UNIQUE personas_contacto.email)', () => {
    const now = '2026-12-11T10:00:00.000Z';
    const a = buildAnonymizedContactFields('30000000-0000-4000-8000-000000000001', now);
    const b = buildAnonymizedContactFields('30000000-0000-4000-8000-000000000002', now);
    expect(a.email).not.toBe(b.email);
    expect(a.email).toBe('anon-30000000000040008000000000000001@anonymized.invalid');
  });

  it('CLIENTE con deuda pendiente conserva datos mínimos para recobro; sin deuda anonimiza ficha completa', () => {
    const withDebt = evaluateGdprImpact({
      alcance: 'CLIENTE',
      clienteId: 'cli-debt',
      clienteNombre: 'Deudora S.L.',
      personaContactoId: null,
      personaContactoNombre: null,
      deudaPendienteCents: 12_550,
      facturasConDeudaCount: 1,
      facturasPreservadasCount: 3,
      documentosPdfPreservadosCount: 3,
      otherActiveCompanyLinks: [],
      exclusiveClientContactCount: 1,
      sharedClientContactCount: 0,
      activeSubscriptionsCount: 1,
    });
    expect(withDebt.datosMinimosRecobroConservados).toBe(true);
    expect(withDebt.nuevoEstadoCliente).toBe('BAJA_SOLICITADA');
    expect(buildAnonymizedClientFields('cli-debt', true).nombre).toBeUndefined();

    const noDebt = evaluateGdprImpact({
      alcance: 'CLIENTE',
      clienteId: 'cli-clean',
      clienteNombre: 'Limpia S.L.',
      personaContactoId: null,
      personaContactoNombre: null,
      deudaPendienteCents: 0,
      facturasConDeudaCount: 0,
      facturasPreservadasCount: 2,
      documentosPdfPreservadosCount: 2,
      otherActiveCompanyLinks: [],
      exclusiveClientContactCount: 1,
      sharedClientContactCount: 0,
      activeSubscriptionsCount: 0,
    });
    expect(noDebt.datosMinimosRecobroConservados).toBe(false);
    expect(noDebt.nuevoEstadoCliente).toBe('INACTIVO');
    expect(buildAnonymizedClientFields('cli-clean', false).nombre).toContain('Cliente Anonimizado');
  });
});

describe('SLICE-12 (6) — Sanitización de auditoría (sanitizeAuditPayload)', () => {
  it('elimina recursivamente apiKey, keyHash, secret y authorization en raíz y objetos anidados', () => {
    const payload = {
      nombre: 'Portal Demo',
      apiKey: 'invh_ext_super_secret',
      key_hash: 'deadbeef',
      authorization: 'Bearer xyz',
      nested: {
        ok: true,
        secret: 's3cr3t',
        deep: [{ plainApiKey: 'hidden', keep: 42 }],
      },
    };
    const sanitized = sanitizeAuditPayload(payload);
    expect(sanitized).toEqual({
      nombre: 'Portal Demo',
      nested: {
        ok: true,
        deep: [{ keep: 42 }],
      },
    });
  });
});
