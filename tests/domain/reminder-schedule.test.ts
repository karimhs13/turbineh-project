import { describe, expect, it } from 'vitest';
import {
  evaluateReminderRule,
  isInvoiceEligibleForReminders,
  type ReminderInvoiceCandidate,
} from '../../src/domain/automation/reminder-schedule';
import { parseBusinessDate } from '../../src/shared/datetime';

function makeInvoice(overrides: Partial<ReminderInvoiceCandidate> = {}): ReminderInvoiceCandidate {
  return {
    id: 'inv-1',
    estado: 'EMITIDA',
    tipo: 'PUNTUAL',
    fechaEmision: parseBusinessDate('2026-11-15'),
    fechaVencimiento: parseBusinessDate('2026-12-15'),
    saldoPendienteCents: 163350,
    ...overrides,
  };
}

describe('SLICE-08 — Cadencia de recordatorios de pago (FR-10, FR-60, RB-21, RB-26)', () => {
  it('aplica exactamente: día de emisión, D-3, D-1 y cada 2 días tras vencimiento', () => {
    const inv = makeInvoice();

    // Día de emisión
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-11-15'))).toEqual({
      claveAviso: 'RECORDATORIO_EMISION',
      tag: 'EMISION',
      diasParaVencimiento: 30,
      diasRetraso: 0,
    });

    // D-4 -> sin aviso
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-11'))).toBeNull();

    // D-3
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-12'))).toEqual({
      claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_3D',
      tag: 'D-3',
      diasParaVencimiento: 3,
      diasRetraso: 0,
    });

    // D-2 -> sin aviso
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-13'))).toBeNull();

    // D-1
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-14'))).toEqual({
      claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_1D',
      tag: 'D-1',
      diasParaVencimiento: 1,
      diasRetraso: 0,
    });

    // Día exacto de vencimiento (0) -> sin aviso
    expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-15'))).toBeNull();

    // Día +1 -> sin aviso
    const overdueInv = makeInvoice({ estado: 'VENCIDA' });
    expect(evaluateReminderRule(overdueInv, parseBusinessDate('2026-12-16'))).toBeNull();

    // Día +2 -> RECORDATORIO_IMPAGO (OVERDUE_D+2)
    expect(evaluateReminderRule(overdueInv, parseBusinessDate('2026-12-17'))).toEqual({
      claveAviso: 'RECORDATORIO_IMPAGO',
      tag: 'OVERDUE_D+2',
      diasParaVencimiento: 0,
      diasRetraso: 2,
    });

    // Día +3 -> sin aviso
    expect(evaluateReminderRule(overdueInv, parseBusinessDate('2026-12-18'))).toBeNull();

    // Día +4 -> RECORDATORIO_IMPAGO (OVERDUE_D+4)
    expect(evaluateReminderRule(overdueInv, parseBusinessDate('2026-12-19'))).toEqual({
      claveAviso: 'RECORDATORIO_IMPAGO',
      tag: 'OVERDUE_D+4',
      diasParaVencimiento: 0,
      diasRetraso: 4,
    });
  });

  it('respeta el plazo particular de vencimiento de cada cliente (15 días vs 45 días, RB-21)', () => {
    const inv15 = makeInvoice({
      fechaEmision: parseBusinessDate('2026-12-01'),
      fechaVencimiento: parseBusinessDate('2026-12-16'),
    });
    const inv45 = makeInvoice({
      fechaEmision: parseBusinessDate('2026-12-01'),
      fechaVencimiento: parseBusinessDate('2027-01-15'),
    });

    // Para inv15 (vence 2026-12-16): D-3 es 2026-12-13, D-1 es 2026-12-15, +2 es 2026-12-18
    expect(evaluateReminderRule(inv15, parseBusinessDate('2026-12-13'))?.tag).toBe('D-3');
    expect(evaluateReminderRule(inv45, parseBusinessDate('2026-12-13'))).toBeNull();

    expect(evaluateReminderRule(inv15, parseBusinessDate('2026-12-15'))?.tag).toBe('D-1');
    expect(evaluateReminderRule(inv15, parseBusinessDate('2026-12-18'))?.tag).toBe('OVERDUE_D+2');

    // Para inv45 (vence 2027-01-15): D-3 es 2027-01-12, D-1 es 2027-01-14, +2 es 2027-01-17
    expect(evaluateReminderRule(inv45, parseBusinessDate('2027-01-12'))?.tag).toBe('D-3');
    expect(evaluateReminderRule(inv45, parseBusinessDate('2027-01-14'))?.tag).toBe('D-1');
    expect(evaluateReminderRule(inv45, parseBusinessDate('2027-01-17'))?.tag).toBe('OVERDUE_D+2');
  });

  it('excluye facturas PAGADA, ANULADA, RECTIFICADA, INCOBRABLE, BORRADOR, saldadas o MIGRADA (RB-26)', () => {
    const closedStates = ['PAGADA', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE', 'BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR'] as const;
    for (const estado of closedStates) {
      const inv = makeInvoice({ estado });
      expect(isInvoiceEligibleForReminders(inv)).toBe(false);
      expect(evaluateReminderRule(inv, parseBusinessDate('2026-12-12'))).toBeNull();
    }

    const zeroBalance = makeInvoice({ saldoPendienteCents: 0 });
    expect(isInvoiceEligibleForReminders(zeroBalance)).toBe(false);
    expect(evaluateReminderRule(zeroBalance, parseBusinessDate('2026-12-12'))).toBeNull();

    const migrated = makeInvoice({ tipo: 'MIGRADA' });
    expect(isInvoiceEligibleForReminders(migrated)).toBe(false);
    expect(evaluateReminderRule(migrated, parseBusinessDate('2026-12-12'))).toBeNull();
  });
});
