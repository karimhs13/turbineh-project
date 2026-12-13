import {
  FISCAL_ID_MIN_NORMALIZED_LENGTH,
  normalizeFiscalIdLoose,
} from '../clients/fiscal-validation';
import { IDIOMA_CONTACTO_VALUES } from '../../infrastructure/db/schema/clients';

/**
 * Parser CSV RFC-4180 determinista para importación de clientes (`FR-70`, `NFR-43`, `RB-19`, `Q-03`).
 * - Soporta separador `,` y `;` (con autodetección), campos entrecomillados con comas/saltos internos y `""`.
 * - Normaliza cabeceras (sin tildes, mayúsculas ni separadores) con alias en español e inglés.
 * - Aísla errores por fila sin corromper ni detener el lote (`NFR-43`).
 * - Detecta duplicados intra-archivo y frente a BD por `idFiscalNormalizado` sin fusión automática (`RB-19`).
 */

export const CANONICAL_CLIENT_CSV_FIELDS = [
  'nombre',
  'sector',
  'ciudad',
  'paisComercial',
  'idFiscal',
  'razonSocial',
  'direccionFiscal',
  'codigoPostal',
  'ciudadFiscal',
  'paisFiscal',
  'divisa',
  'condicionesPagoDias',
  'contactoNombre',
  'contactoEmail',
  'contactoTelefono',
  'contactoIdioma',
] as const;

export type CanonicalClientCsvField = (typeof CANONICAL_CLIENT_CSV_FIELDS)[number];

const HEADER_ALIASES: Record<string, CanonicalClientCsvField> = {
  nombre: 'nombre',
  nombrecomercial: 'nombre',
  empresa: 'nombre',
  cliente: 'nombre',
  name: 'nombre',
  company: 'nombre',
  companyname: 'nombre',
  sector: 'sector',
  industria: 'sector',
  industry: 'sector',
  ciudad: 'ciudad',
  ciudadcomercial: 'ciudad',
  city: 'ciudad',
  pais: 'paisComercial',
  paiscomercial: 'paisComercial',
  country: 'paisComercial',
  idfiscal: 'idFiscal',
  nif: 'idFiscal',
  cif: 'idFiscal',
  vat: 'idFiscal',
  taxid: 'idFiscal',
  identificacionfiscal: 'idFiscal',
  razonsocial: 'razonSocial',
  legalname: 'razonSocial',
  nombrefiscal: 'razonSocial',
  direccionfiscal: 'direccionFiscal',
  direccion: 'direccionFiscal',
  fiscaladdress: 'direccionFiscal',
  address: 'direccionFiscal',
  codigopostal: 'codigoPostal',
  cp: 'codigoPostal',
  postalcode: 'codigoPostal',
  zip: 'codigoPostal',
  ciudadfiscal: 'ciudadFiscal',
  fiscalcity: 'ciudadFiscal',
  paisfiscal: 'paisFiscal',
  fiscalcountry: 'paisFiscal',
  divisa: 'divisa',
  moneda: 'divisa',
  currency: 'divisa',
  condicionespagodias: 'condicionesPagoDias',
  plazopagodias: 'condicionesPagoDias',
  diaspago: 'condicionesPagoDias',
  paymenttermsdays: 'condicionesPagoDias',
  contactonombre: 'contactoNombre',
  contactname: 'contactoNombre',
  nombrecontacto: 'contactoNombre',
  contactoemail: 'contactoEmail',
  emailcontacto: 'contactoEmail',
  email: 'contactoEmail',
  contactemail: 'contactoEmail',
  correo: 'contactoEmail',
  contactotelefono: 'contactoTelefono',
  telefonocontacto: 'contactoTelefono',
  telefono: 'contactoTelefono',
  contactphone: 'contactoTelefono',
  phone: 'contactoTelefono',
  contactoidioma: 'contactoIdioma',
  idiomacontacto: 'contactoIdioma',
  idioma: 'contactoIdioma',
  language: 'contactoIdioma',
  contactlanguage: 'contactoIdioma',
};

const VALID_IDIOMAS: ReadonlySet<string> = new Set(IDIOMA_CONTACTO_VALUES);
const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Autodetecta separador `,` o `;` inspeccionando la primera línea fuera de comillas. */
export function detectCsvDelimiter(csvText: string): ',' | ';' {
  const clean = csvText.replace(/^\uFEFF/, '');
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === ',') commas += 1;
      if (ch === ';') semicolons += 1;
    }
  }
  return semicolons > commas ? ';' : ',';
}

/** Parser RFC-4180 que devuelve matriz de filas y columnas. */
export function parseCsvMatrix(csvText: string, delimiter: ',' | ';'): string[][] {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Ignorar filas completamente vacías al final
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export interface ParsedClientCsvData {
  nombre: string;
  sector: string;
  ciudad: string;
  paisComercial: string;
  idFiscal: string;
  idFiscalNormalizado: string;
  razonSocial: string;
  direccionFiscal: string;
  codigoPostal: string | null;
  ciudadFiscal: string;
  paisFiscal: string;
  divisa: string;
  condicionesPagoDias: number | null;
  contactoNombre: string | null;
  contactoEmail: string | null;
  contactoTelefono: string | null;
  contactoIdioma: (typeof IDIOMA_CONTACTO_VALUES)[number];
}

export interface ParsedClientCsvRow {
  rowNumber: number;
  estado: 'VALIDA' | 'ADVERTENCIA_DUPLICADO' | 'ERROR';
  errores: string[];
  advertencias: string[];
  duplicadoExistenteClienteId: string | null;
  duplicadoExistenteNombre: string | null;
  duplicadoEnArchivoFila: number | null;
  datos: ParsedClientCsvData | null;
}

export interface ClientCsvParseResult {
  delimiter: ',' | ';';
  headers: string[];
  detectedMapping: Record<string, string>;
  totalFilas: number;
  filasValidas: number;
  filasDuplicadas: number;
  filasErroneas: number;
  rows: ParsedClientCsvRow[];
}

export interface ExistingFiscalIdMatch {
  clienteId: string;
  nombre: string;
}

export function parseClientsCsv(options: {
  csvText: string;
  delimiter?: ',' | ';' | 'auto';
  columnMapping?: Record<string, string>;
  existingByFiscalId?: ReadonlyMap<string, ExistingFiscalIdMatch>;
}): ClientCsvParseResult {
  const delimiter =
    options.delimiter === undefined || options.delimiter === 'auto'
      ? detectCsvDelimiter(options.csvText)
      : options.delimiter;

  const matrix = parseCsvMatrix(options.csvText, delimiter);
  if (matrix.length === 0) {
    return {
      delimiter,
      headers: [],
      detectedMapping: {},
      totalFilas: 0,
      filasValidas: 0,
      filasDuplicadas: 0,
      filasErroneas: 0,
      rows: [],
    };
  }

  const rawHeaders = (matrix[0] ?? []).map((h) => h.trim());
  const detectedMapping: Record<string, string> = {};
  const fieldToIndex = new Map<CanonicalClientCsvField, number>();

  // 1. Autodetección por alias
  rawHeaders.forEach((header, idx) => {
    const normalized = normalizeHeaderKey(header);
    const canonical = HEADER_ALIASES[normalized];
    if (canonical !== undefined && !fieldToIndex.has(canonical)) {
      detectedMapping[canonical] = header;
      fieldToIndex.set(canonical, idx);
    }
  });

  // 2. Override explícito del usuario (`columnMapping`: canonicalField -> csvHeaderName)
  if (options.columnMapping !== undefined) {
    for (const [canonicalKey, headerName] of Object.entries(options.columnMapping)) {
      if (!CANONICAL_CLIENT_CSV_FIELDS.includes(canonicalKey as CanonicalClientCsvField)) continue;
      const canonical = canonicalKey as CanonicalClientCsvField;
      if (headerName.trim().length === 0) {
        fieldToIndex.delete(canonical);
        delete detectedMapping[canonical];
        continue;
      }
      const idx = rawHeaders.findIndex((h) => h === headerName || normalizeHeaderKey(h) === normalizeHeaderKey(headerName));
      if (idx >= 0) {
        fieldToIndex.set(canonical, idx);
        detectedMapping[canonical] = rawHeaders[idx]!;
      }
    }
  }

  const readCell = (rawRow: readonly string[], field: CanonicalClientCsvField): string => {
    const idx = fieldToIndex.get(field);
    if (idx === undefined) return '';
    return (rawRow[idx] ?? '').trim();
  };

  const seenInFile = new Map<string, number>();
  const rows: ParsedClientCsvRow[] = [];
  let filasValidas = 0;
  let filasDuplicadas = 0;
  let filasErroneas = 0;

  for (let i = 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i]!;
    const rowNumber = i + 1;
    const errores: string[] = [];
    const advertencias: string[] = [];

    const nombre = readCell(rawRow, 'nombre');
    const sector = readCell(rawRow, 'sector') || 'General';
    const ciudad = readCell(rawRow, 'ciudad');
    const rawPaisComercial = readCell(rawRow, 'paisComercial').toUpperCase();
    const idFiscal = readCell(rawRow, 'idFiscal');
    const razonSocial = readCell(rawRow, 'razonSocial') || nombre;
    const direccionFiscal = readCell(rawRow, 'direccionFiscal');
    const codigoPostalRaw = readCell(rawRow, 'codigoPostal');
    const ciudadFiscal = readCell(rawRow, 'ciudadFiscal') || ciudad;
    const rawPaisFiscal = (readCell(rawRow, 'paisFiscal') || rawPaisComercial).toUpperCase();
    const paisComercial = rawPaisComercial || rawPaisFiscal;
    const divisa = (readCell(rawRow, 'divisa') || 'EUR').toUpperCase();
    const condicionesRaw = readCell(rawRow, 'condicionesPagoDias');
    const contactoNombreRaw = readCell(rawRow, 'contactoNombre');
    const contactoEmailRaw = readCell(rawRow, 'contactoEmail').toLowerCase();
    const contactoTelefonoRaw = readCell(rawRow, 'contactoTelefono');
    const contactoIdiomaRaw = (readCell(rawRow, 'contactoIdioma') || 'es').toLowerCase();

    if (nombre.length < 2) {
      errores.push(`Fila ${rowNumber}: el nombre comercial es obligatorio (mínimo 2 caracteres).`);
    }
    if (ciudad.length < 2) {
      errores.push(`Fila ${rowNumber}: la ciudad es obligatoria.`);
    }
    if (!/^[A-Z]{2}$/.test(paisComercial)) {
      errores.push(`Fila ${rowNumber}: país comercial inválido "${paisComercial || '(vacío)'}" (se espera código ISO-2, p. ej. ES).`);
    }
    const idFiscalNormalizado = normalizeFiscalIdLoose(idFiscal);
    if (idFiscalNormalizado.length < FISCAL_ID_MIN_NORMALIZED_LENGTH || !/^[A-Z0-9]+$/.test(idFiscalNormalizado)) {
      errores.push(`Fila ${rowNumber}: el identificador fiscal (NIF/CIF/VAT) es obligatorio y debe contener al menos 3 caracteres alfanuméricos.`);
    }
    if (razonSocial.length < 2) {
      errores.push(`Fila ${rowNumber}: la razón social es obligatoria.`);
    }
    if (direccionFiscal.length < 3) {
      errores.push(`Fila ${rowNumber}: la dirección fiscal es obligatoria.`);
    }
    if (!/^[A-Z]{2}$/.test(rawPaisFiscal)) {
      errores.push(`Fila ${rowNumber}: país fiscal inválido "${rawPaisFiscal || '(vacío)'}" (se espera código ISO-2).`);
    }
    if (!/^[A-Z]{3}$/.test(divisa)) {
      errores.push(`Fila ${rowNumber}: divisa inválida "${divisa}" (se espera código ISO-3, p. ej. EUR).`);
    }

    let condicionesPagoDias: number | null = null;
    if (condicionesRaw.length > 0) {
      const parsedDays = Number(condicionesRaw);
      if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 180) {
        errores.push(`Fila ${rowNumber}: condiciones de pago inválidas "${condicionesRaw}" (debe ser un entero entre 0 y 180 días).`);
      } else {
        condicionesPagoDias = parsedDays;
      }
    }

    if (contactoEmailRaw.length > 0 && !SIMPLE_EMAIL_PATTERN.test(contactoEmailRaw)) {
      errores.push(`Fila ${rowNumber}: correo de contacto inválido "${contactoEmailRaw}".`);
    }
    if (contactoEmailRaw.length > 0 && contactoNombreRaw.length === 0) {
      errores.push(`Fila ${rowNumber}: si se indica correo de contacto, el nombre del contacto es obligatorio.`);
    }

    const contactoIdioma = (VALID_IDIOMAS.has(contactoIdiomaRaw)
      ? contactoIdiomaRaw
      : 'es') as (typeof IDIOMA_CONTACTO_VALUES)[number];

    if (errores.length > 0) {
      filasErroneas += 1;
      rows.push({
        rowNumber,
        estado: 'ERROR',
        errores,
        advertencias,
        duplicadoExistenteClienteId: null,
        duplicadoExistenteNombre: null,
        duplicadoEnArchivoFila: null,
        datos: null,
      });
      continue;
    }

    let duplicadoExistenteClienteId: string | null = null;
    let duplicadoExistenteNombre: string | null = null;
    let duplicadoEnArchivoFila: number | null = null;

    const existingMatch = options.existingByFiscalId?.get(idFiscalNormalizado);
    if (existingMatch !== undefined) {
      duplicadoExistenteClienteId = existingMatch.clienteId;
      duplicadoExistenteNombre = existingMatch.nombre;
      advertencias.push(
        `Posible duplicado por NIF/VAT (${idFiscalNormalizado}): coincide con el cliente existente "${existingMatch.nombre}" (RB-19, sin fusión automática).`,
      );
    }

    const firstRowInFile = seenInFile.get(idFiscalNormalizado);
    if (firstRowInFile !== undefined) {
      duplicadoEnArchivoFila = firstRowInFile;
      advertencias.push(
        `Duplicado dentro del archivo CSV: el identificador fiscal ${idFiscalNormalizado} ya apareció en la fila ${firstRowInFile}.`,
      );
    } else {
      seenInFile.set(idFiscalNormalizado, rowNumber);
    }

    const isDuplicate = duplicadoExistenteClienteId !== null || duplicadoEnArchivoFila !== null;
    if (isDuplicate) {
      filasDuplicadas += 1;
    } else {
      filasValidas += 1;
    }

    rows.push({
      rowNumber,
      estado: isDuplicate ? 'ADVERTENCIA_DUPLICADO' : 'VALIDA',
      errores: [],
      advertencias,
      duplicadoExistenteClienteId,
      duplicadoExistenteNombre,
      duplicadoEnArchivoFila,
      datos: {
        nombre,
        sector,
        ciudad,
        paisComercial,
        idFiscal,
        idFiscalNormalizado,
        razonSocial,
        direccionFiscal,
        codigoPostal: codigoPostalRaw.length > 0 ? codigoPostalRaw : null,
        ciudadFiscal,
        paisFiscal: rawPaisFiscal,
        divisa,
        condicionesPagoDias,
        contactoNombre: contactoNombreRaw.length > 0 ? contactoNombreRaw : null,
        contactoEmail: contactoEmailRaw.length > 0 ? contactoEmailRaw : null,
        contactoTelefono: contactoTelefonoRaw.length > 0 ? contactoTelefonoRaw : null,
        contactoIdioma,
      },
    });
  }

  return {
    delimiter,
    headers: rawHeaders,
    detectedMapping,
    totalFilas: rows.length,
    filasValidas,
    filasDuplicadas,
    filasErroneas,
    rows,
  };
}
