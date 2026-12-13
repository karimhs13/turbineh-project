import { describe, expect, it } from 'vitest';
import {
  CalendarioLaboral,
  checkBusinessDayWithCalendars,
  weekdayUtc,
} from '../../../src/domain/automation/calendario-laboral';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { UnprocessableEntityError } from '../../../src/shared/errors';

describe('CalendarioLaboral — cálculo puro de días hábiles (FR-28, NFR-20, RB-03)', () => {
  const cal2026 = new CalendarioLaboral({
    anio: 2026,
    pais: 'ES',
    nombre: 'España 2026',
    diasNoLaborables: [0, 6],
    festivos: [
      { fecha: parseBusinessDate('2026-01-01'), nombre: 'Año Nuevo' },
      { fecha: parseBusinessDate('2026-10-12'), nombre: 'Fiesta Nacional de España' }, // Lunes
      { fecha: parseBusinessDate('2026-12-25'), nombre: 'Navidad' }, // Viernes
    ],
  });

  const cal2027 = new CalendarioLaboral({
    anio: 2027,
    pais: 'ES',
    nombre: 'España 2027',
    diasNoLaborables: [0, 6],
    festivos: [
      { fecha: parseBusinessDate('2027-01-01'), nombre: 'Año Nuevo' }, // Viernes
      { fecha: parseBusinessDate('2027-01-06'), nombre: 'Epifanía' },
    ],
  });

  it('día laborable normal (miércoles sin festivo) → esDiaHabil true y devuelve la misma fecha', () => {
    const wed = parseBusinessDate('2026-10-14');
    expect(weekdayUtc(wed)).toBe(3);
    expect(cal2026.esDiaHabil(wed)).toBe(true);
    expect(cal2026.motivoNoHabil(wed)).toBeNull();
    expect(cal2026.calcularSiguienteDiaHabil(wed)).toBe('2026-10-14');
  });

  it('sábado pospone al lunes (+2d) y domingo pospone al lunes (+1d)', () => {
    const sat = parseBusinessDate('2026-10-17');
    const sun = parseBusinessDate('2026-10-18');
    expect(cal2026.esDiaHabil(sat)).toBe(false);
    expect(cal2026.esDiaHabil(sun)).toBe(false);
    expect(cal2026.calcularSiguienteDiaHabil(sat)).toBe('2026-10-19');
    expect(cal2026.calcularSiguienteDiaHabil(sun)).toBe('2026-10-19');
  });

  it('lunes festivo tras fin de semana (sáb + dom + lun festivo) → pospone al martes (+3d)', () => {
    const sat = parseBusinessDate('2026-10-10');
    const monHoliday = parseBusinessDate('2026-10-12');
    expect(cal2026.esDiaHabil(monHoliday)).toBe(false);
    expect(cal2026.motivoNoHabil(monHoliday)).toContain('Fiesta Nacional');
    expect(cal2026.calcularSiguienteDiaHabil(sat)).toBe('2026-10-13');
    expect(cal2026.calcularSiguienteDiaHabil(monHoliday)).toBe('2026-10-13');
  });

  it('puente de festivos consecutivos y salto de año (2026-12-31 hábil vs 2027-01-01 festivo + fin de semana → 2027-01-04)', () => {
    const thuDec31 = parseBusinessDate('2026-12-31');
    expect(cal2026.esDiaHabil(thuDec31)).toBe(true);
    expect(cal2026.calcularSiguienteDiaHabil(thuDec31, cal2027)).toBe('2026-12-31');

    // Si 2026-12-31 también fuese festivo, cruza el cambio de año saltando 2027-01-01 (festivo), 02 (sáb), 03 (dom) → 2027-01-04 (lunes).
    const cal2026WithDec31 = new CalendarioLaboral({
      anio: 2026,
      pais: 'ES',
      nombre: 'España 2026 puente',
      diasNoLaborables: [0, 6],
      festivos: [
        { fecha: parseBusinessDate('2026-12-25'), nombre: 'Navidad' },
        { fecha: parseBusinessDate('2026-12-31'), nombre: 'Fin de Año' },
      ],
    });
    const calendars = new Map<number, CalendarioLaboral>([
      [2026, cal2026WithDec31],
      [2027, cal2027],
    ]);
    const check = checkBusinessDayWithCalendars(parseBusinessDate('2026-12-31'), 'ES', calendars);
    expect(check.esDiaHabil).toBe(false);
    expect(check.siguienteDiaHabil).toBe('2027-01-04');

    // Navidad viernes 2026-12-25 + sáb 26 + dom 27 → lunes 2026-12-28
    expect(cal2026.calcularSiguienteDiaHabil(parseBusinessDate('2026-12-25'))).toBe('2026-12-28');
  });

  it('rechaza configuración con los 7 días de la semana no laborables (422) y festivo de otro año (422)', () => {
    expect(
      () =>
        new CalendarioLaboral({
          anio: 2026,
          pais: 'ES',
          nombre: 'Inválido',
          diasNoLaborables: [0, 1, 2, 3, 4, 5, 6],
        }),
    ).toThrow(UnprocessableEntityError);

    expect(() => cal2026.validarFestivo(parseBusinessDate('2027-01-01'))).toThrow(UnprocessableEntityError);
  });
});
