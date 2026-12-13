import { describe, expect, it } from 'vitest';
import {
  buildDeferredDeliveryItemKey,
  buildMaintenanceDelegationItemKey,
  buildMaintenanceOverdueItemKey,
  buildMaintenanceReactivationItemKey,
  buildRecurringDeliveryIdempotencyKey,
  buildRecurringInvoiceItemKey,
  buildReminderDeliveryIdempotencyKey,
  buildReminderItemKey,
  buildTaskIdempotencyKey,
  extractYearMonth,
  toBillingPeriodEnd,
  toBillingPeriodStart,
} from '../../src/domain/automation/batch-idempotency';
import { parseBusinessDate } from '../../src/shared/datetime';

describe('SLICE-08 — Claves de idempotencia batch y cálculo de periodo (NFR-05, Q-05)', () => {
  it('buildTaskIdempotencyKey genera claves deterministas exactas para cada proceso', () => {
    const d1 = parseBusinessDate('2027-01-15');
    const d2 = parseBusinessDate('2027-01-01');
    const d3 = parseBusinessDate('2026-12-12');

    expect(buildTaskIdempotencyKey('RECURRING_BILLING', d1)).toBe('RECURRING_BILLING:2027-01');
    expect(buildTaskIdempotencyKey('RECURRING_BILLING', d2)).toBe('RECURRING_BILLING:2027-01');
    expect(buildTaskIdempotencyKey('PAYMENT_REMINDERS', d3)).toBe('PAYMENT_REMINDERS:2026-12-12');
    expect(buildTaskIdempotencyKey('DAILY_MAINTENANCE', d3)).toBe('DAILY_MAINTENANCE:2026-12-12');
  });

  it('toBillingPeriodStart y toBillingPeriodEnd normalizan correctamente los límites del mes (incluyendo bisiesto)', () => {
    expect(extractYearMonth(parseBusinessDate('2027-01-15'))).toBe('2027-01');
    expect(toBillingPeriodStart(parseBusinessDate('2027-01-15'))).toBe('2027-01-01');
    expect(toBillingPeriodStart(parseBusinessDate('2026-12-01'))).toBe('2026-12-01');
    expect(toBillingPeriodEnd('2027-01')).toBe('2027-01-31');
    expect(toBillingPeriodEnd('2027-02')).toBe('2027-02-28');
    expect(toBillingPeriodEnd('2028-02')).toBe('2028-02-29');
  });

  it('las claves de elemento y entrega de recordatorios son únicas por (facturaId, contactoId, tag) y estables', () => {
    const k1 = buildReminderDeliveryIdempotencyKey('inv-1', 'c-1', 'D-3');
    const k2 = buildReminderDeliveryIdempotencyKey('inv-1', 'c-1', 'D-3');
    const k3 = buildReminderDeliveryIdempotencyKey('inv-1', 'c-2', 'D-3');
    const k4 = buildReminderDeliveryIdempotencyKey('inv-1', 'c-1', 'D-1');

    expect(k1).toBe('REMINDER:inv-1:c-1:D-3');
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);

    expect(buildRecurringInvoiceItemKey('sub-1', '2027-01')).toBe('SUB:sub-1:2027-01');
    expect(buildRecurringDeliveryIdempotencyKey('inv-1', 'c-1')).toBe('RECURRING_INVOICE:inv-1:c-1');
    expect(buildReminderItemKey('inv-1', 'OVERDUE_D+2')).toBe('REMINDER:inv-1:OVERDUE_D+2');
    expect(buildDeferredDeliveryItemKey('del-1')).toBe('DEFERRED:del-1');
    expect(buildMaintenanceOverdueItemKey('inv-1')).toBe('OVERDUE:inv-1');
    expect(buildMaintenanceReactivationItemKey('sub-1')).toBe('REACTIVATION:sub-1');
    expect(buildMaintenanceDelegationItemKey('deg-1')).toBe('DELEGATION:deg-1');
  });
});
