import { describe, expect, it } from 'vitest';
import {
  ProrrateoDiasRealesStrategy,
  ProrrateoStrategyRegistry,
  SinProrrateoStrategy,
  type IProrrateoStrategy,
  type ProrrateoInput,
  type ProrrateoResult,
} from '../../../src/domain/subscriptions/prorrateo-strategy';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { cents } from '../../../src/shared/money';

const diasReales = new ProrrateoDiasRealesStrategy();

function calc(tarifa: number, fecha: string, divisa = 'EUR'): ProrrateoResult {
  return diasReales.calcular({ tarifaMensualCents: cents(tarifa), fechaInicio: parseBusinessDate(fecha), divisa });
}

describe('ProrrateoDiasRealesStrategy (Strategy, FR-06, FR-52, RB-17, NFR-36, Q-01)', () => {
  it('alta el día 1: sin prorrateo, mes completo y ciclo ordinario ese mismo día', () => {
    const r = calc(15000, '2026-05-01');
    expect(r).toMatchObject({
      estrategia: 'DIAS_REALES',
      aplicaProrrateo: false,
      diasFacturados: 31,
      diasTotalesMes: 31,
      importeProrrateadoCents: 15000,
      esUltimoDiaMes: false,
      fechaFinPeriodoInicial: '2026-05-31',
      fechaInicioCicloOrdinario: '2026-05-01',
    });
    expect(r.formulaLegible).toContain('Sin prorrateo');
    expect(r.formulaLegible).toContain('31/31');
  });

  it('alta a mitad de un mes de 30 días: 65000 × 16/30 = 34666,67 → 34667 céntimos exactos', () => {
    const r = calc(65000, '2025-11-15');
    expect(r).toMatchObject({
      aplicaProrrateo: true,
      diasFacturados: 16,
      diasTotalesMes: 30,
      importeProrrateadoCents: 34667,
      esUltimoDiaMes: false,
      fechaFinPeriodoInicial: '2025-11-30',
      fechaInicioCicloOrdinario: '2025-12-01',
    });
    expect(Number.isInteger(r.importeProrrateadoCents)).toBe(true);
  });

  it('alta el último día de un mes de 31 días factura exactamente 1/31 (RB-17)', () => {
    const r = calc(12000, '2025-03-31');
    expect(r).toMatchObject({
      esUltimoDiaMes: true,
      diasFacturados: 1,
      diasTotalesMes: 31,
      importeProrrateadoCents: 387,
      fechaFinPeriodoInicial: '2025-03-31',
      fechaInicioCicloOrdinario: '2025-04-01',
    });
    expect(r.desglose).toContain('último día del mes');
  });

  it('31 de diciembre: 1/31 = 1000 céntimos y el ciclo ordinario cambia de año', () => {
    const r = calc(31000, '2026-12-31');
    expect(r.importeProrrateadoCents).toBe(1000);
    expect(r.diasFacturados).toBe(1);
    expect(r.esUltimoDiaMes).toBe(true);
    expect(r.fechaInicioCicloOrdinario).toBe('2027-01-01');
  });

  it('febrero común (28 días) y bisiesto (29 días)', () => {
    const comun = calc(28000, '2026-02-28');
    expect(comun).toMatchObject({ diasTotalesMes: 28, diasFacturados: 1, importeProrrateadoCents: 1000, esUltimoDiaMes: true });
    const bisiestoUltimo = calc(29000, '2028-02-29');
    expect(bisiestoUltimo).toMatchObject({ diasTotalesMes: 29, diasFacturados: 1, importeProrrateadoCents: 1000, esUltimoDiaMes: true });
    expect(bisiestoUltimo.fechaInicioCicloOrdinario).toBe('2028-03-01');
    const bisiestoMitad = calc(29000, '2028-02-15');
    expect(bisiestoMitad).toMatchObject({ diasTotalesMes: 29, diasFacturados: 15, importeProrrateadoCents: 15000, esUltimoDiaMes: false });
  });

  it('redondeo determinista half-away-from-zero sin coma flotante', () => {
    expect(calc(100, '2026-04-16').importeProrrateadoCents).toBe(50); // 100 × 15/30 = 50
    expect(calc(101, '2026-04-16').importeProrrateadoCents).toBe(51); // 101 × 15/30 = 50,5 → 51
    expect(calc(0, '2026-04-16').importeProrrateadoCents).toBe(0);
    expect(calc(0, '2026-04-01').importeProrrateadoCents).toBe(0);
  });

  it('formulaLegible y desglose incluyen días facturados, días del mes e importes formateados', () => {
    const r = calc(65000, '2025-11-15');
    expect(r.formulaLegible).toMatch(/650,00\s€ × \(16 \/ 30 días\) = 346,67\s€/u);
    expect(r.desglose).toContain('2025-11-15');
    expect(r.desglose).toContain('2025-11-30');
    expect(r.desglose).toContain('16 de 30 días');
    expect(r.desglose).toContain('2025-12-01');
    expect(r.desglose).toMatch(/346,67\s€/u);
  });

  it('rechaza fechas inexistentes e importes no enteros', () => {
    expect(() => calc(1000, '2026-02-29')).toThrow(RangeError);
    expect(() => diasReales.calcular({ tarifaMensualCents: 10.5 as never, fechaInicio: '2026-01-10' as never, divisa: 'EUR' })).toThrow(RangeError);
  });
});

describe('SinProrrateoStrategy y ProrrateoStrategyRegistry (OCP)', () => {
  it('SinProrrateoStrategy factura siempre la mensualidad completa', () => {
    const s = new SinProrrateoStrategy();
    const mitad = s.calcular({ tarifaMensualCents: cents(65000), fechaInicio: parseBusinessDate('2025-11-15'), divisa: 'EUR' });
    expect(mitad).toMatchObject({
      estrategia: 'SIN_PRORRATEO',
      aplicaProrrateo: false,
      importeProrrateadoCents: 65000,
      diasFacturados: 30,
      diasTotalesMes: 30,
      fechaInicioCicloOrdinario: '2025-12-01',
    });
    const ultimo = s.calcular({ tarifaMensualCents: cents(12000), fechaInicio: parseBusinessDate('2025-03-31'), divisa: 'EUR' });
    expect(ultimo.importeProrrateadoCents).toBe(12000);
    const diaUno = s.calcular({ tarifaMensualCents: cents(12000), fechaInicio: parseBusinessDate('2025-03-01'), divisa: 'EUR' });
    expect(diaUno.fechaInicioCicloOrdinario).toBe('2025-03-01');
  });

  it('el registro resuelve ambas estrategias normativas y rechaza códigos desconocidos', () => {
    const registry = new ProrrateoStrategyRegistry();
    expect(registry.get('DIAS_REALES')).toBeInstanceOf(ProrrateoDiasRealesStrategy);
    expect(registry.get('SIN_PRORRATEO')).toBeInstanceOf(SinProrrateoStrategy);
    expect(registry.codigos().sort()).toEqual(['DIAS_REALES', 'SIN_PRORRATEO']);
    expect(() => registry.get('QUINCENAL')).toThrow(RangeError);
  });

  it('admite registrar una tercera estrategia personalizada sin modificar el código existente', () => {
    class ProrrateoQuincenalStrategy implements IProrrateoStrategy {
      readonly codigo = 'QUINCENAL';
      readonly nombre = 'Media mensualidad si el alta es en la segunda quincena';
      calcular(input: ProrrateoInput): ProrrateoResult {
        const base = new ProrrateoDiasRealesStrategy().calcular(input);
        const segundaQuincena = Number(input.fechaInicio.slice(8, 10)) > 15;
        const importe = segundaQuincena ? cents(Math.round(input.tarifaMensualCents / 2)) : input.tarifaMensualCents;
        return { ...base, estrategia: this.codigo, importeProrrateadoCents: importe, formulaLegible: `Quincenal = ${importe}` };
      }
    }
    const registry = new ProrrateoStrategyRegistry().register(new ProrrateoQuincenalStrategy());
    expect(registry.has('QUINCENAL')).toBe(true);
    const r = registry.get('QUINCENAL').calcular({ tarifaMensualCents: cents(10000), fechaInicio: parseBusinessDate('2026-04-20'), divisa: 'EUR' });
    expect(r.importeProrrateadoCents).toBe(5000);
    // Las estrategias existentes siguen intactas.
    expect(registry.get('DIAS_REALES').calcular({ tarifaMensualCents: cents(10000), fechaInicio: parseBusinessDate('2026-04-20'), divisa: 'EUR' }).importeProrrateadoCents).toBe(3667);
  });
});
