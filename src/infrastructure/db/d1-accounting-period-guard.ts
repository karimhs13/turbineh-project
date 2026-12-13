import { and, eq, gte, lte } from 'drizzle-orm';
import type { IAccountingPeriodGuard } from '../../application/billing/ports';
import { createClosedPeriodError } from '../../domain/governance/accounting-period';
import type { BusinessDate } from '../../shared/datetime';
import type { AppDatabase } from './client';
import { periodosContables } from './schema';

/**
 * Implementación real sobre D1 de `IAccountingPeriodGuard` (`FR-36`, `RB-08`, `SLICE-12`).
 * Sustituye a `AllowAllPeriodsGuard` en `src/worker/composition.ts` aplicando el Principio Abierto/Cerrado:
 * una fecha contable `d` está bloqueada si existe al menos un `PeriodoContable` en estado `CERRADO`
 * cuyo rango `[fecha_inicio, fecha_fin]` la incluya.
 */
export class D1AccountingPeriodGuard implements IAccountingPeriodGuard {
  constructor(private readonly db: AppDatabase) {}

  private async findBlockingClosedPeriod(fechaContable: BusinessDate) {
    const row = await this.db
      .select({
        id: periodosContables.id,
        codigoPeriodo: periodosContables.codigoPeriodo,
        fechaInicio: periodosContables.fechaInicio,
        fechaFin: periodosContables.fechaFin,
      })
      .from(periodosContables)
      .where(
        and(
          eq(periodosContables.estado, 'CERRADO'),
          lte(periodosContables.fechaInicio, fechaContable),
          gte(periodosContables.fechaFin, fechaContable),
        ),
      )
      .get();
    if (!row) return null;
    return {
      id: row.id,
      codigoPeriodo: row.codigoPeriodo,
      fechaInicio: row.fechaInicio as BusinessDate,
      fechaFin: row.fechaFin as BusinessDate,
    };
  }

  async isPeriodOpen(fechaContable: BusinessDate): Promise<boolean> {
    const blocking = await this.findBlockingClosedPeriod(fechaContable);
    return blocking === null;
  }

  async assertPeriodOpen(fechaContable: BusinessDate): Promise<void> {
    const blocking = await this.findBlockingClosedPeriod(fechaContable);
    if (blocking !== null) {
      throw createClosedPeriodError(fechaContable, blocking);
    }
  }
}
