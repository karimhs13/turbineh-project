import { daysInMonth, parseBusinessDate, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError, ValidationError } from '../../shared/errors';
import type { EstadoPeriodoContable, TipoPeriodoContable } from '../../shared/schemas/governance';

/**
 * Reglas de dominio de `PeriodoContable` (`FR-36`, `RB-08`, `RB-33`).
 * Derivación determinista de fechas contables `YYYY-MM` / `YYYY-Q1..Q4` y máquina de estados `ABIERTO ↔ CERRADO`.
 */

const MONTHLY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const QUARTERLY_PATTERN = /^(\d{4})-Q([1-4])$/;

export interface DerivedPeriodRange {
  tipoPeriodo: TipoPeriodoContable;
  codigoPeriodo: string;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
}

export interface AccountingPeriodRangeLike {
  id: string;
  codigoPeriodo: string;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
  estado: EstadoPeriodoContable;
}

/**
 * Deriva determinísticamente `fechaInicio` y `fechaFin` a partir de `tipoPeriodo` y `codigoPeriodo`.
 * Rechaza códigos malformados (`2026-13`, `2026-Q5`, `2026-00`, etc.) con `ValidationError` (400).
 */
export function deriveAccountingPeriodRange(
  tipoPeriodo: TipoPeriodoContable,
  rawCodigoPeriodo: string,
): DerivedPeriodRange {
  const codigo = rawCodigoPeriodo.trim().toUpperCase();

  if (tipoPeriodo === 'MENSUAL') {
    const match = MONTHLY_PATTERN.exec(codigo);
    if (!match) {
      throw new ValidationError(
        `Código de periodo mensual inválido: "${rawCodigoPeriodo}". Use el formato YYYY-MM (meses 01 a 12).`,
        { details: { issues: [{ path: 'codigoPeriodo', message: 'Formato esperado YYYY-MM (01..12).' }] } },
      );
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year < 1970 || year > 9999) {
      throw new ValidationError(`Año fuera de rango (1970-9999): ${year}.`);
    }
    const lastDay = daysInMonth(year, month);
    const mm = String(month).padStart(2, '0');
    const dd = String(lastDay).padStart(2, '0');
    return {
      tipoPeriodo: 'MENSUAL',
      codigoPeriodo: `${year}-${mm}`,
      fechaInicio: parseBusinessDate(`${year}-${mm}-01`),
      fechaFin: parseBusinessDate(`${year}-${mm}-${dd}`),
    };
  }

  const match = QUARTERLY_PATTERN.exec(codigo);
  if (!match) {
    throw new ValidationError(
      `Código de periodo trimestral inválido: "${rawCodigoPeriodo}". Use el formato YYYY-Q1..Q4.`,
      { details: { issues: [{ path: 'codigoPeriodo', message: 'Formato esperado YYYY-Q1..Q4.' }] } },
    );
  }
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  if (year < 1970 || year > 9999) {
    throw new ValidationError(`Año fuera de rango (1970-9999): ${year}.`);
  }
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const lastDay = daysInMonth(year, endMonth);
  const startMm = String(startMonth).padStart(2, '0');
  const endMm = String(endMonth).padStart(2, '0');
  const endDd = String(lastDay).padStart(2, '0');

  return {
    tipoPeriodo: 'TRIMESTRAL',
    codigoPeriodo: `${year}-Q${quarter}`,
    fechaInicio: parseBusinessDate(`${year}-${startMm}-01`),
    fechaFin: parseBusinessDate(`${year}-${endMm}-${endDd}`),
  };
}

/** Comprueba inclusión exacta en el rango cerrado `[fechaInicio, fechaFin]` (`RB-08`). */
export function isBusinessDateInPeriod(
  fechaContable: BusinessDate,
  periodo: Pick<AccountingPeriodRangeLike, 'fechaInicio' | 'fechaFin'>,
): boolean {
  return periodo.fechaInicio <= fechaContable && fechaContable <= periodo.fechaFin;
}

/** Devuelve el primer periodo `CERRADO` que cubre `fechaContable`, o `null` si la fecha es operable. */
export function findBlockingClosedPeriod(
  fechaContable: BusinessDate,
  periodos: readonly AccountingPeriodRangeLike[],
): AccountingPeriodRangeLike | null {
  for (const periodo of periodos) {
    if (periodo.estado === 'CERRADO' && isBusinessDateInPeriod(fechaContable, periodo)) {
      return periodo;
    }
  }
  return null;
}

/** Valida transición `ABIERTO → CERRADO`. */
export function assertCanClosePeriod(estado: EstadoPeriodoContable, codigoPeriodo: string): void {
  if (estado !== 'ABIERTO') {
    throw new UnprocessableEntityError(`El periodo contable ${codigoPeriodo} ya se encuentra cerrado.`, {
      details: { rule: 'PERIODO_YA_CERRADO', codigoPeriodo, estado },
    });
  }
}

/** Valida transición `CERRADO → ABIERTO` (exclusiva de Superadministrador vía Proxy). */
export function assertCanReopenPeriod(estado: EstadoPeriodoContable, codigoPeriodo: string): void {
  if (estado !== 'CERRADO') {
    throw new UnprocessableEntityError(`El periodo contable ${codigoPeriodo} ya se encuentra abierto.`, {
      details: { rule: 'PERIODO_YA_ABIERTO', codigoPeriodo, estado },
    });
  }
}

/** Error estándar `422` de bloqueo contable `RB-08` (`details.rule = 'PERIODO_CERRADO'`). */
export function createClosedPeriodError(
  fechaContable: BusinessDate,
  periodo: Pick<AccountingPeriodRangeLike, 'id' | 'codigoPeriodo' | 'fechaInicio' | 'fechaFin'>,
): UnprocessableEntityError {
  return new UnprocessableEntityError(
    `La fecha contable ${fechaContable} pertenece al periodo cerrado ${periodo.codigoPeriodo} (${periodo.fechaInicio} a ${periodo.fechaFin}). Reabra el periodo con permiso de Superadministrador para operar en esa fecha (RB-08).`,
    {
      details: {
        rule: 'PERIODO_CERRADO',
        fechaContable,
        periodoContableId: periodo.id,
        codigoPeriodo: periodo.codigoPeriodo,
        fechaInicio: periodo.fechaInicio,
        fechaFin: periodo.fechaFin,
      },
    },
  );
}
