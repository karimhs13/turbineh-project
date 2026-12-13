import { daysInMonth, parseBusinessDate, type BusinessDate } from '../../shared/datetime';
import { cents, formatMoney, multiplyCentsByRatio, type Cents } from '../../shared/money';

/**
 * Patrón **Strategy** — cálculo del prorrateo de la primera mensualidad (FR-06, FR-52, RB-17, NFR-36, Q-01).
 *
 * Todas las tarifas son **cuotas mensuales en céntimos enteros**: la estrategia recibe directamente
 * `tarifaAcordadaCents` y nunca usa coma flotante (`multiplyCentsByRatio` con `BigInt` y redondeo
 * *half-away-from-zero*).
 */

/** Estrategias normativas persistibles en `suscripciones.estrategia_prorrateo`. */
export type CodigoEstrategiaNormativa = 'DIAS_REALES' | 'SIN_PRORRATEO';

/**
 * Código de estrategia: las dos normativas más cualquier estrategia futura registrada sin modificar el
 * código existente (OCP). La persistencia solo admite las normativas (CHECK en D1 + Zod).
 */
export type CodigoEstrategiaProrrateo = CodigoEstrategiaNormativa | (string & Record<never, never>);

export interface ProrrateoInput {
  tarifaMensualCents: Cents;
  fechaInicio: BusinessDate;
  divisa: string;
}

export interface ProrrateoResult {
  estrategia: CodigoEstrategiaProrrateo;
  aplicaProrrateo: boolean;
  importeProrrateadoCents: Cents;
  tarifaMensualCents: Cents;
  divisa: string;
  fechaInicio: BusinessDate;
  fechaFinPeriodoInicial: BusinessDate;
  fechaInicioCicloOrdinario: BusinessDate;
  diasFacturados: number;
  diasTotalesMes: number;
  esUltimoDiaMes: boolean;
  formulaLegible: string;
  desglose: string;
}

export interface IProrrateoStrategy {
  readonly codigo: CodigoEstrategiaProrrateo;
  readonly nombre: string;
  calcular(input: ProrrateoInput): ProrrateoResult;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

interface FechaDescompuesta {
  year: number;
  month: number;
  day: number;
  diasTotalesMes: number;
  fechaFinPeriodoInicial: BusinessDate;
  primerDiaMesSiguiente: BusinessDate;
}

/** Descompone una fecha contable validada y deriva los límites del periodo inicial. */
function descomponer(fechaInicio: BusinessDate): FechaDescompuesta {
  const valid = parseBusinessDate(fechaInicio);
  const year = Number(valid.slice(0, 4));
  const month = Number(valid.slice(5, 7));
  const day = Number(valid.slice(8, 10));
  const diasTotalesMes = daysInMonth(year, month);
  return {
    year,
    month,
    day,
    diasTotalesMes,
    fechaFinPeriodoInicial: parseBusinessDate(`${year}-${pad2(month)}-${pad2(diasTotalesMes)}`),
    primerDiaMesSiguiente: parseBusinessDate(month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`),
  };
}

function assertTarifa(tarifa: Cents): Cents {
  const value = cents(tarifa);
  if (value < 0) throw new RangeError('La tarifa mensual no puede ser negativa.');
  return value;
}

/** Estrategia normativa: días naturales reales del mes de alta. */
export class ProrrateoDiasRealesStrategy implements IProrrateoStrategy {
  readonly codigo = 'DIAS_REALES' as const;
  readonly nombre = 'Prorrateo por días reales del mes';

  calcular(input: ProrrateoInput): ProrrateoResult {
    const tarifa = assertTarifa(input.tarifaMensualCents);
    const f = descomponer(input.fechaInicio);
    const base = {
      estrategia: this.codigo,
      tarifaMensualCents: tarifa,
      divisa: input.divisa,
      fechaInicio: input.fechaInicio,
      fechaFinPeriodoInicial: f.fechaFinPeriodoInicial,
      diasTotalesMes: f.diasTotalesMes,
    };

    // Caso A — alta el día 1: mes completo, el ciclo ordinario empieza ese mismo día.
    if (f.day === 1) {
      return {
        ...base,
        aplicaProrrateo: false,
        importeProrrateadoCents: tarifa,
        fechaInicioCicloOrdinario: input.fechaInicio,
        diasFacturados: f.diasTotalesMes,
        esUltimoDiaMes: false,
        formulaLegible: `Sin prorrateo: alta el día 1 (${f.diasTotalesMes}/${f.diasTotalesMes} días) = ${formatMoney(tarifa, input.divisa)}`,
        desglose:
          `Alta el ${input.fechaInicio} (día 1): se factura el mes completo de ${f.diasTotalesMes} días ` +
          `hasta el ${f.fechaFinPeriodoInicial}. El ciclo ordinario completo comienza el ${input.fechaInicio}.`,
      };
    }

    // Caso B — alta entre el día 2 y el último día del mes (el último día factura exactamente 1/diasMes, RB-17).
    const diasFacturados = f.diasTotalesMes - f.day + 1;
    const esUltimoDiaMes = f.day === f.diasTotalesMes;
    const importe = multiplyCentsByRatio(tarifa, diasFacturados, f.diasTotalesMes);
    const diasTexto = esUltimoDiaMes
      ? `se factura 1 día (alta el último día del mes, ${diasFacturados}/${f.diasTotalesMes})`
      : `se facturan ${diasFacturados} de ${f.diasTotalesMes} días`;
    return {
      ...base,
      aplicaProrrateo: true,
      importeProrrateadoCents: importe,
      fechaInicioCicloOrdinario: f.primerDiaMesSiguiente,
      diasFacturados,
      esUltimoDiaMes,
      formulaLegible: `${formatMoney(tarifa, input.divisa)} × (${diasFacturados} / ${f.diasTotalesMes} días) = ${formatMoney(importe, input.divisa)}`,
      desglose:
        `Alta el ${input.fechaInicio}: periodo inicial hasta el ${f.fechaFinPeriodoInicial}, ${diasTexto}, ` +
        `importe ${formatMoney(importe, input.divisa)}. El ciclo ordinario completo comienza el ${f.primerDiaMesSiguiente}.`,
    };
  }
}

/** Estrategia alternativa (demostración OCP): factura siempre la cuota mensual completa. */
export class SinProrrateoStrategy implements IProrrateoStrategy {
  readonly codigo = 'SIN_PRORRATEO' as const;
  readonly nombre = 'Sin prorrateo (mensualidad completa)';

  calcular(input: ProrrateoInput): ProrrateoResult {
    const tarifa = assertTarifa(input.tarifaMensualCents);
    const f = descomponer(input.fechaInicio);
    const fechaInicioCicloOrdinario = f.day === 1 ? input.fechaInicio : f.primerDiaMesSiguiente;
    return {
      estrategia: this.codigo,
      aplicaProrrateo: false,
      importeProrrateadoCents: tarifa,
      tarifaMensualCents: tarifa,
      divisa: input.divisa,
      fechaInicio: input.fechaInicio,
      fechaFinPeriodoInicial: f.fechaFinPeriodoInicial,
      fechaInicioCicloOrdinario,
      diasFacturados: f.diasTotalesMes,
      diasTotalesMes: f.diasTotalesMes,
      esUltimoDiaMes: f.day === f.diasTotalesMes,
      formulaLegible: `Sin prorrateo: mensualidad completa (${f.diasTotalesMes}/${f.diasTotalesMes} días) = ${formatMoney(tarifa, input.divisa)}`,
      desglose:
        `Alta el ${input.fechaInicio}: se factura la mensualidad completa (${formatMoney(tarifa, input.divisa)}) ` +
        `por el periodo inicial hasta el ${f.fechaFinPeriodoInicial}. El ciclo ordinario completo comienza el ${fechaInicioCicloOrdinario}.`,
    };
  }
}

/**
 * Registro de estrategias (Principio Abierto/Cerrado): los servicios piden la estrategia por código y
 * nuevas estrategias se registran sin modificar el código existente.
 */
export class ProrrateoStrategyRegistry {
  private readonly strategies = new Map<string, IProrrateoStrategy>();

  constructor(initial: readonly IProrrateoStrategy[] = [new ProrrateoDiasRealesStrategy(), new SinProrrateoStrategy()]) {
    for (const strategy of initial) this.register(strategy);
  }

  register(strategy: IProrrateoStrategy): this {
    this.strategies.set(strategy.codigo, strategy);
    return this;
  }

  has(codigo: string): boolean {
    return this.strategies.has(codigo);
  }

  get(codigo: string): IProrrateoStrategy {
    const strategy = this.strategies.get(codigo);
    if (strategy === undefined) {
      throw new RangeError(`Estrategia de prorrateo no registrada: «${codigo}».`);
    }
    return strategy;
  }

  codigos(): string[] {
    return [...this.strategies.keys()];
  }
}
