import type { BusinessDate } from '../../shared/datetime';
import type { IAccountingPeriodGuard } from './ports';

/**
 * Implementación por defecto de `IAccountingPeriodGuard` en SLICE-05: todos los periodos están abiertos.
 * En SLICE-12 se sustituirá por `D1AccountingPeriodGuard` (cierre/reapertura de `PeriodoContable`) sin
 * modificar `FacturacionFacade` (Principio Abierto/Cerrado, RB-08).
 */
export class AllowAllPeriodsGuard implements IAccountingPeriodGuard {
  async isPeriodOpen(_fechaContable: BusinessDate): Promise<boolean> {
    return true;
  }

  async assertPeriodOpen(_fechaContable: BusinessDate): Promise<void> {
    // Sin periodos contables gestionados todavía: nunca bloquea.
  }
}
