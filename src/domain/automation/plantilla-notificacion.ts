import { UnprocessableEntityError } from '../../shared/errors';
import { cents, type Cents } from '../../shared/money';
import type { CanalEnvio, CodigoPlantilla, IdiomaPlantilla } from '../../shared/communications';

/**
 * Lógica pura de `PlantillaNotificacion` (FR-79, FR-80, RB-32):
 * - Catálogo cerrado de variables permitidas (`ALLOWED_TEMPLATE_VARIABLES`), excluyendo comentarios internos.
 * - Validación sintáctica de placeholders `{{variable}}` y llaves desbalanceadas (`422`).
 * - Renderizado determinista con importes formateados desde céntimos enteros.
 * - Resolución de idioma con fallback determinista a `es`.
 */

export const ALLOWED_TEMPLATE_VARIABLES = [
  'emisorNombre',
  'emisorEmail',
  'emisorTelefono',
  'clienteNombre',
  'clienteRazonSocial',
  'contactoNombre',
  'contactoEmail',
  'facturaNumero',
  'facturaFechaEmision',
  'facturaFechaVencimiento',
  'facturaImporteTotal',
  'facturaSaldoPendiente',
  'facturaDivisa',
  'facturaPeriodo',
  'diasParaVencimiento',
  'diasRetraso',
] as const;

export type TemplateVariableName = (typeof ALLOWED_TEMPLATE_VARIABLES)[number];

const ALLOWED_SET: ReadonlySet<string> = new Set<string>(ALLOWED_TEMPLATE_VARIABLES);

/** Contexto estricto de renderizado: únicamente variables públicas permitidas (RB-32). */
export type TemplateRenderContext = Readonly<Record<TemplateVariableName, string>>;

export interface TemplateValidationResult {
  readonly valid: boolean;
  readonly variablesUsadas: string[];
  readonly variablesInvalidas: string[];
  readonly erroresSintaxis: string[];
}

export interface TemplateLanguageCandidate {
  readonly id: string;
  readonly codigo: CodigoPlantilla;
  readonly canal: CanalEnvio;
  readonly idioma: IdiomaPlantilla;
  readonly activa: boolean;
}

/**
 * Formatea un importe en céntimos enteros sin coma flotante (`163350`, `'EUR'` → `'1.633,50 EUR'`).
 * 100 % determinista en cualquier runtime V8/ICU.
 */
export function formatTemplateAmount(amountCents: Cents, currency: string): string {
  const safe = cents(amountCents);
  const value = BigInt(safe);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = (abs / 100n).toString();
  const fraction = (abs % 100n).toString().padStart(2, '0');
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${groupedWhole},${fraction} ${currency.toUpperCase()}`;
}

/**
 * Analiza un texto buscando llaves desbalanceadas o placeholders `{{...}}` malformados/desconocidos.
 */
function analyzeSingleText(text: string, fieldLabel: string): {
  used: string[];
  invalid: string[];
  syntaxErrors: string[];
} {
  const used: string[] = [];
  const invalid: string[] = [];
  const syntaxErrors: string[] = [];

  let cursor = 0;
  while (cursor < text.length) {
    const openIdx = text.indexOf('{{', cursor);
    const closeIdx = text.indexOf('}}', cursor);

    if (closeIdx !== -1 && (openIdx === -1 || closeIdx < openIdx)) {
      syntaxErrors.push(`${fieldLabel}: se encontraron llaves de cierre "}}" sin apertura correspondiente.`);
      cursor = closeIdx + 2;
      continue;
    }

    if (openIdx === -1) break;

    // Detecta apertura anidada (p. ej. "{{{var}}}" o "{{foo {{bar}}")
    const nextOpenIdx = text.indexOf('{{', openIdx + 2);
    const matchingCloseIdx = text.indexOf('}}', openIdx + 2);

    if (matchingCloseIdx === -1) {
      syntaxErrors.push(`${fieldLabel}: variable sin cerrar cerca de "${text.slice(openIdx, openIdx + 30)}".`);
      break;
    }

    if (nextOpenIdx !== -1 && nextOpenIdx < matchingCloseIdx) {
      syntaxErrors.push(`${fieldLabel}: llaves anidadas o sin cerrar antes de "${text.slice(openIdx, matchingCloseIdx + 2)}".`);
      cursor = nextOpenIdx;
      continue;
    }

    const rawName = text.slice(openIdx + 2, matchingCloseIdx);
    const trimmed = rawName.trim();

    if (trimmed.length === 0 || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(trimmed) || trimmed !== rawName) {
      syntaxErrors.push(`${fieldLabel}: sintaxis inválida en "{{${rawName}}}". Use únicamente "{{nombreVariable}}".`);
    } else if (!ALLOWED_SET.has(trimmed)) {
      invalid.push(trimmed);
    } else {
      used.push(trimmed);
    }

    cursor = matchingCloseIdx + 2;
  }

  return { used, invalid, syntaxErrors };
}

/** Extrae y valida todas las variables de asunto y contenido contra `ALLOWED_TEMPLATE_VARIABLES`. */
export function validateTemplateContent(asunto: string | null | undefined, contenido: string): TemplateValidationResult {
  const usedSet = new Set<string>();
  const invalidSet = new Set<string>();
  const syntaxErrors: string[] = [];

  if (typeof asunto === 'string' && asunto.length > 0) {
    const subjectAnalysis = analyzeSingleText(asunto, 'Asunto');
    for (const v of subjectAnalysis.used) usedSet.add(v);
    for (const v of subjectAnalysis.invalid) invalidSet.add(v);
    syntaxErrors.push(...subjectAnalysis.syntaxErrors);
  }

  const bodyAnalysis = analyzeSingleText(contenido, 'Contenido');
  for (const v of bodyAnalysis.used) usedSet.add(v);
  for (const v of bodyAnalysis.invalid) invalidSet.add(v);
  syntaxErrors.push(...bodyAnalysis.syntaxErrors);

  const variablesUsadas = [...usedSet];
  const variablesInvalidas = [...invalidSet];

  return {
    valid: variablesInvalidas.length === 0 && syntaxErrors.length === 0,
    variablesUsadas,
    variablesInvalidas,
    erroresSintaxis: syntaxErrors,
  };
}

/** Lanza `422 UnprocessableEntityError` si existen variables no permitidas o llaves malformadas. */
export function assertValidTemplateContent(asunto: string | null | undefined, contenido: string): TemplateValidationResult {
  const result = validateTemplateContent(asunto, contenido);
  if (!result.valid) {
    const parts: string[] = [];
    if (result.variablesInvalidas.length > 0) {
      parts.push(`Variables no permitidas: ${result.variablesInvalidas.map((v) => `{{${v}}}`).join(', ')}.`);
    }
    if (result.erroresSintaxis.length > 0) {
      parts.push(result.erroresSintaxis.join(' '));
    }
    throw new UnprocessableEntityError(parts.join(' '), {
      details: {
        rule: 'TEMPLATE_VARIABLES_INVALID',
        variablesInvalidas: result.variablesInvalidas,
        erroresSintaxis: result.erroresSintaxis,
        variablesPermitidas: [...ALLOWED_TEMPLATE_VARIABLES],
      },
    });
  }
  return result;
}

/** Renderiza una cadena sustituyendo únicamente variables válidas de `ALLOWED_TEMPLATE_VARIABLES`. */
export function renderTemplateText(template: string, context: TemplateRenderContext): string {
  return template.replace(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g, (full, name: string) => {
    if (!ALLOWED_SET.has(name)) return full;
    return context[name as TemplateVariableName];
  });
}

/** Valida y renderiza asunto + contenido de una plantilla con un contexto seguro (`RB-32`). */
export function renderTemplate(
  asunto: string | null,
  contenido: string,
  context: TemplateRenderContext,
): { asuntoRenderizado: string | null; contenidoRenderizado: string; variablesUsadas: string[] } {
  const validation = assertValidTemplateContent(asunto, contenido);
  return {
    asuntoRenderizado: asunto === null ? null : renderTemplateText(asunto, context),
    contenidoRenderizado: renderTemplateText(contenido, context),
    variablesUsadas: validation.variablesUsadas,
  };
}

/**
 * Resuelve la plantilla activa para `(codigo, canal, preferredLanguage)` con fallback determinista a `'es'` (FR-80).
 * Si no existe activa ni en el idioma del contacto ni en `'es'`, lanza `422 TEMPLATE_NOT_FOUND`.
 */
export function resolveTemplateForLanguage<T extends TemplateLanguageCandidate>(
  candidates: readonly T[],
  codigo: CodigoPlantilla,
  canal: CanalEnvio,
  preferredLanguage: IdiomaPlantilla,
): { template: T; idiomaAplicado: IdiomaPlantilla; usedFallback: boolean } {
  const exact = candidates.find(
    (t) => t.activa && t.codigo === codigo && t.canal === canal && t.idioma === preferredLanguage,
  );
  if (exact !== undefined) {
    return { template: exact, idiomaAplicado: exact.idioma, usedFallback: false };
  }

  if (preferredLanguage !== 'es') {
    const fallback = candidates.find((t) => t.activa && t.codigo === codigo && t.canal === canal && t.idioma === 'es');
    if (fallback !== undefined) {
      return { template: fallback, idiomaAplicado: 'es', usedFallback: true };
    }
  }

  throw new UnprocessableEntityError(
    `No existe ninguna plantilla activa para ${codigo} (${canal}) en idioma «${preferredLanguage}» ni en español («es»).`,
    {
      details: {
        rule: 'TEMPLATE_NOT_FOUND',
        codigo,
        canal,
        idiomaSolicitado: preferredLanguage,
      },
    },
  );
}

/** Contexto sintético de demostración para previsualización/pruebas de plantilla sin factura real (FR-79). */
export function buildSampleTemplateContext(overrides?: Partial<TemplateRenderContext>): TemplateRenderContext {
  return {
    emisorNombre: 'TurbineH Energía y Servicios S.L.',
    emisorEmail: 'facturacion@turbineh.com',
    emisorTelefono: '+34951000100',
    clienteNombre: 'Norte Solar Energía S.L.',
    clienteRazonSocial: 'Norte Solar Energía S.L.',
    contactoNombre: 'Marta Roldán',
    contactoEmail: 'marta.roldan@nortesolar.example',
    facturaNumero: 'FAC-2026-000001',
    facturaFechaEmision: '2026-11-15',
    facturaFechaVencimiento: '2026-12-15',
    facturaImporteTotal: formatTemplateAmount(cents(163350), 'EUR'),
    facturaSaldoPendiente: formatTemplateAmount(cents(163350), 'EUR'),
    facturaDivisa: 'EUR',
    facturaPeriodo: '2026-11',
    diasParaVencimiento: '3',
    diasRetraso: '0',
    ...overrides,
  };
}
