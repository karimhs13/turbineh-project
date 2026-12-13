import { parseUtcIso, toBusinessDate } from '../shared/datetime';
import app from './app';
import { createCronBatchRunner } from './composition';
import { logJson } from './middleware/structuredLogger';

/**
 * Entrypoint del Worker de InvoiceH.
 * - `fetch`: API Hono (`/api/*`); el resto lo sirve Workers Static Assets (SPA).
 * - `scheduled`: Cron Trigger diario (`0 2 * * *`) ejecutando secuencialmente
 *   `MantenimientoDiarioBatch` → `FacturacionMensualBatch` (si el mes no está completado, Q-05) → `RecordatoriosPagoBatch`.
 */
export default {
  fetch: app.fetch,

  async scheduled(controller, env, _ctx): Promise<void> {
    const scheduledIso = parseUtcIso(new Date(controller.scheduledTime).toISOString());
    const fechaNegocio = toBusinessDate(scheduledIso);
    const requestId = crypto.randomUUID();

    logJson({
      level: 'info',
      event: 'cron.triggered',
      cron: controller.cron,
      scheduledTime: scheduledIso,
      fechaNegocio,
      requestId,
      message: 'Iniciando ciclo diario de tareas batch automáticas (SLICE-08).',
    });

    try {
      const runner = createCronBatchRunner(env);
      const report = await runner.runDailyCronCycle(fechaNegocio, {
        requestId,
        ipOrigen: null,
        userAgent: 'cloudflare-cron',
      });

      logJson({
        level: 'info',
        event: 'cron.completed',
        cron: controller.cron,
        scheduledTime: scheduledIso,
        fechaNegocio,
        requestId,
        steps: report.steps,
        message: 'Ciclo diario de tareas batch finalizado.',
      });
    } catch (error) {
      logJson({
        level: 'error',
        event: 'cron.failed',
        cron: controller.cron,
        scheduledTime: scheduledIso,
        fechaNegocio,
        requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  },
} satisfies ExportedHandler<Env>;
