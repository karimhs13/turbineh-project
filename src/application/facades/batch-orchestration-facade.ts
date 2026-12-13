import { buildTaskIdempotencyKey } from '../../domain/automation/batch-idempotency';
import { isResumableBatchTask, isStaleRunningBatchTask, type TipoProcesoBatch } from '../../shared/batch';
import { nowUtcIso, parseBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type {
  BatchPreviewResponse,
  BatchRunResponse,
  BatchTaskDetailResponse,
  BatchTaskItemPublic,
  BatchTasksListResponse,
  BatchTaskSummary,
  GetBatchTaskQuery,
  ListBatchTasksQuery,
  PreviewBatchTaskRequest,
  ResumeBatchTaskRequest,
  RunBatchTaskRequest,
  SystemHealthPanelResponse,
} from '../../shared/schemas/batch';
import type { FacturacionMensualBatch } from '../batch/facturacion-mensual-batch';
import type { MantenimientoDiarioBatch } from '../batch/mantenimiento-diario-batch';
import type {
  BatchTaskItemRecord,
  BatchTaskRecord,
  IBatchTaskRepository,
  ISystemHealthQueryPort,
} from '../batch/ports';
import type { RecordatoriosPagoBatch } from '../batch/recordatorios-pago-batch';
import type { BatchRunResult, TareaBatchTemplate } from '../batch/tarea-batch-template';
import type { ILatestBackupQueryPort } from '../governance/ports';
import type { Clock } from '../security/ports';
import type { AuthenticatedActor, RequestContext } from '../security/types';

export const CRON_SCHEDULE_EXPRESSION = '0 2 * * *';

export interface CronCycleStepResult {
  tipoProceso: TipoProcesoBatch;
  executed: boolean;
  skippedReason?: string;
  estado?: string;
  taskId?: string;
  error?: string;
}

export interface CronCycleReport {
  fechaNegocio: BusinessDate;
  steps: CronCycleStepResult[];
}

export interface IBatchOrchestrationFacade {
  listTasks(query: ListBatchTasksQuery): Promise<BatchTasksListResponse>;
  getTask(id: string, query: GetBatchTaskQuery): Promise<BatchTaskDetailResponse>;
  previewTask(input: PreviewBatchTaskRequest): Promise<BatchPreviewResponse>;
  runManualTask(
    actor: AuthenticatedActor,
    input: RunBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<{ statusCode: 200 | 201; body: BatchRunResponse }>;
  resumeTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: ResumeBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<BatchRunResponse>;
  runDailyCronCycle(fechaNegocio: BusinessDate, ctx: RequestContext): Promise<CronCycleReport>;
  getSystemHealthPanel(): Promise<SystemHealthPanelResponse>;
}

export interface BatchOrchestrationFacadeDeps {
  batchRepo: IBatchTaskRepository;
  healthQuery: ISystemHealthQueryPort;
  recurringBillingBatch: FacturacionMensualBatch;
  paymentRemindersBatch: RecordatoriosPagoBatch;
  dailyMaintenanceBatch: MantenimientoDiarioBatch;
  latestBackupQuery?: ILatestBackupQueryPort;
  clock?: Clock;
}

function toTaskSummary(row: BatchTaskRecord): BatchTaskSummary {
  return {
    id: row.id,
    nombre: row.nombre,
    tipoProceso: row.tipoProceso,
    origen: row.origen,
    fechaNegocio: row.fechaNegocio,
    periodoObjetivo: row.periodoObjetivo,
    claveIdempotencia: row.claveIdempotencia,
    estado: row.estado,
    fechaInicio: row.fechaInicio,
    fechaFin: row.fechaFin,
    duracionMs: row.duracionMs,
    numeroReintentos: row.numeroReintentos,
    totalElementos: row.totalElementos,
    elementosProcesados: row.elementosProcesados,
    elementosExitosos: row.elementosExitosos,
    elementosOmitidos: row.elementosOmitidos,
    elementosFallidos: row.elementosFallidos,
    motivoFalloGlobal: row.motivoFalloGlobal,
    resumen: row.resumen,
    iniciadoPorUsuarioId: row.iniciadoPorUsuarioId,
    iniciadoPorNombre: row.iniciadoPorNombre,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toItemPublic(row: BatchTaskItemRecord): BatchTaskItemPublic {
  return {
    id: row.id,
    tareaBatchId: row.tareaBatchId,
    claveElemento: row.claveElemento,
    claveIdempotenciaGlobal: row.claveIdempotenciaGlobal,
    orden: row.orden,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    clienteNombre: row.clienteNombre,
    suscripcionId: row.suscripcionId,
    facturaId: row.facturaId,
    facturaNumero: row.facturaNumero,
    estado: row.estado,
    codigoResultado: row.codigoResultado,
    detalle: row.detalle,
    datos: row.datos,
    procesadoEn: row.procesadoEn,
  };
}

function toRunResponse(result: BatchRunResult): BatchRunResponse {
  return {
    tarea: toTaskSummary(result.tarea),
    alreadyCompleted: result.alreadyCompleted,
    resumed: result.resumed,
    items: result.items.map(toItemPublic),
  };
}

/**
 * Patrón **Facade** (`BatchOrchestrationFacade`):
 * Punto de entrada unificado (detrás de `AuthorizationServiceProxy` para HTTP y directo para Cron `scheduled()`)
 * para previsualización de alcance (`FR-81`), ejecución en Modo Demo, reanudación idempotente tras fallo (`NFR-47`, `Q-05`),
 * consulta del registro diario (`FR-78`) y Panel de Salud Operativo (`FR-91`, `NFR-29`).
 */
export class BatchOrchestrationFacade implements IBatchOrchestrationFacade {
  private readonly clock: Clock;

  constructor(private readonly deps: BatchOrchestrationFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  private getBatchForProcess(tipoProceso: TipoProcesoBatch): TareaBatchTemplate<unknown> {
    switch (tipoProceso) {
      case 'RECURRING_BILLING':
        return this.deps.recurringBillingBatch as TareaBatchTemplate<unknown>;
      case 'PAYMENT_REMINDERS':
        return this.deps.paymentRemindersBatch as TareaBatchTemplate<unknown>;
      case 'DAILY_MAINTENANCE':
        return this.deps.dailyMaintenanceBatch as TareaBatchTemplate<unknown>;
    }
  }

  async listTasks(query: ListBatchTasksQuery): Promise<BatchTasksListResponse> {
    const { items, total } = await this.deps.batchRepo.list({
      tipoProceso: query.tipoProceso,
      estado: query.estado,
      origen: query.origen,
      fechaDesde: query.fechaDesde === undefined ? undefined : parseBusinessDate(query.fechaDesde),
      fechaHasta: query.fechaHasta === undefined ? undefined : parseBusinessDate(query.fechaHasta),
      limit: query.limit,
      offset: query.offset,
    });

    return {
      items: items.map(toTaskSummary),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getTask(id: string, query: GetBatchTaskQuery): Promise<BatchTaskDetailResponse> {
    const task = await this.deps.batchRepo.findById(id);
    if (task === null) {
      throw new NotFoundError('La tarea batch solicitada no existe.');
    }

    const [itemsResult, enviosResumen] = await Promise.all([
      this.deps.batchRepo.listItems(id, {
        estadoItem: query.estadoItem,
        limit: query.limit,
        offset: query.offset,
      }),
      this.deps.batchRepo.countDeliveriesSummary(id),
    ]);

    return {
      tarea: toTaskSummary(task),
      items: itemsResult.items.map(toItemPublic),
      totalItems: itemsResult.total,
      limit: query.limit,
      offset: query.offset,
      enviosResumen,
    };
  }

  async previewTask(input: PreviewBatchTaskRequest): Promise<BatchPreviewResponse> {
    const fechaNegocio = parseBusinessDate(input.fechaNegocio);
    const batch = this.getBatchForProcess(input.tipoProceso);
    return batch.preview({
      fechaNegocio,
      enviarFacturas: input.enviarFacturas,
    });
  }

  async runManualTask(
    actor: AuthenticatedActor,
    input: RunBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<{ statusCode: 200 | 201; body: BatchRunResponse }> {
    const fechaNegocio = parseBusinessDate(input.fechaNegocio);
    const batch = this.getBatchForProcess(input.tipoProceso);
    const result = await batch.execute({
      fechaNegocio,
      origen: 'MANUAL_DEMO',
      actor,
      ctx,
      enviarFacturas: input.enviarFacturas,
      falloForzadoEnIndice: input.falloForzadoEnIndice,
    });
    return {
      statusCode: result.alreadyCompleted ? 200 : 201,
      body: toRunResponse(result),
    };
  }

  async resumeTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: ResumeBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<BatchRunResponse> {
    const existing = await this.deps.batchRepo.findById(taskId);
    if (existing === null) {
      throw new NotFoundError('La tarea batch solicitada no existe.');
    }
    const nowMs = this.clock().getTime();
    if (existing.estado === 'EN_EJECUCION' && !isStaleRunningBatchTask(existing, nowMs)) {
      throw new ConflictError('La tarea batch ya se encuentra en ejecución.', {
        details: { conflictType: 'BATCH_TASK_RUNNING', taskId },
      });
    }
    if (!isResumableBatchTask(existing, nowMs)) {
      throw new UnprocessableEntityError(
        `Solo pueden reanudarse tareas en estado FALLIDA, COMPLETADA_CON_ERRORES o interrumpidas en EN_EJECUCION (estado actual: ${existing.estado}).`,
        { details: { rule: 'BATCH_TASK_NOT_RESUMABLE', estado: existing.estado } },
      );
    }

    const batch = this.getBatchForProcess(existing.tipoProceso);
    const result = await batch.execute({
      fechaNegocio: existing.fechaNegocio,
      origen: 'REANUDACION',
      actor,
      ctx,
      // Sin valor explícito se reutiliza el parámetro con el que se creó la tarea (M-2).
      enviarFacturas: input.enviarFacturas,
      falloForzadoEnIndice: input.falloForzadoEnIndice,
      resumeTaskId: taskId,
    });
    return toRunResponse(result);
  }

  /**
   * Ciclo diario completo invocado por el Cron Trigger `scheduled()` (`0 2 * * *`):
   * 1. `MantenimientoDiarioBatch` (actualiza vencimientos antes de evaluar recordatorios).
   * 2. `FacturacionMensualBatch` si aún no existe una tarea `COMPLETADA` para el mes (día 1 y autorrecuperación día 2+, `Q-05`).
   * 3. `RecordatoriosPagoBatch` (despacha aplazados y evalúa cadencia del día).
   * Cada paso está aislado en `try/catch` para que un fallo en uno no impida los demás.
   */
  async runDailyCronCycle(fechaNegocio: BusinessDate, ctx: RequestContext): Promise<CronCycleReport> {
    const steps: CronCycleStepResult[] = [];

    // 1. Mantenimiento diario
    try {
      const res = await this.deps.dailyMaintenanceBatch.execute({
        fechaNegocio,
        origen: 'CRON',
        actor: null,
        ctx,
      });
      steps.push({
        tipoProceso: 'DAILY_MAINTENANCE',
        executed: !res.alreadyCompleted,
        ...(res.alreadyCompleted ? { skippedReason: 'ALREADY_COMPLETED' } : {}),
        estado: res.tarea.estado,
        taskId: res.tarea.id,
      });
    } catch (error) {
      steps.push({
        tipoProceso: 'DAILY_MAINTENANCE',
        executed: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // 2. Facturación mensual recurrente (día 1 o recuperación automática del mismo mes si no está COMPLETADA, Q-05)
    try {
      const monthlyKey = buildTaskIdempotencyKey('RECURRING_BILLING', fechaNegocio);
      const existingMonthly = await this.deps.batchRepo.findByIdempotencyKey(monthlyKey);
      if (existingMonthly !== null && existingMonthly.estado === 'COMPLETADA') {
        steps.push({
          tipoProceso: 'RECURRING_BILLING',
          executed: false,
          skippedReason: 'MONTH_ALREADY_COMPLETED',
          estado: existingMonthly.estado,
          taskId: existingMonthly.id,
        });
      } else {
        const res = await this.deps.recurringBillingBatch.execute({
          fechaNegocio,
          origen: 'CRON',
          actor: null,
          ctx,
          enviarFacturas: true,
        });
        steps.push({
          tipoProceso: 'RECURRING_BILLING',
          executed: !res.alreadyCompleted,
          ...(res.alreadyCompleted ? { skippedReason: 'ALREADY_COMPLETED' } : {}),
          estado: res.tarea.estado,
          taskId: res.tarea.id,
        });
      }
    } catch (error) {
      steps.push({
        tipoProceso: 'RECURRING_BILLING',
        executed: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // 3. Recordatorios de pago y despacho de aplazados
    try {
      const res = await this.deps.paymentRemindersBatch.execute({
        fechaNegocio,
        origen: 'CRON',
        actor: null,
        ctx,
      });
      steps.push({
        tipoProceso: 'PAYMENT_REMINDERS',
        executed: !res.alreadyCompleted,
        ...(res.alreadyCompleted ? { skippedReason: 'ALREADY_COMPLETED' } : {}),
        estado: res.tarea.estado,
        taskId: res.tarea.id,
      });
    } catch (error) {
      steps.push({
        tipoProceso: 'PAYMENT_REMINDERS',
        executed: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return { fechaNegocio, steps };
  }

  /** Panel de Salud Operativo completo (`FR-91`, `NFR-29`). */
  async getSystemHealthPanel(): Promise<SystemHealthPanelResponse> {
    const nowDate = this.clock();
    const timestamp = nowUtcIso(this.clock);
    const since7dIso = new Date(nowDate.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [d1, r2, ultimaCron, lastRecurring, lastReminders, lastMaintenance, stats7d, commsStats, latestBackup] =
      await Promise.all([
        this.deps.healthQuery.checkD1(),
        this.deps.healthQuery.checkR2(),
        this.deps.batchRepo.findLatestCron(),
        this.deps.batchRepo.findLatestByProcess('RECURRING_BILLING'),
        this.deps.batchRepo.findLatestByProcess('PAYMENT_REMINDERS'),
        this.deps.batchRepo.findLatestByProcess('DAILY_MAINTENANCE'),
        this.deps.healthQuery.getBatchStatsLast7Days(since7dIso),
        this.deps.healthQuery.getCommunicationsHealthStats(since7dIso),
        this.deps.latestBackupQuery ? this.deps.latestBackupQuery.findLatestBackupForHealth() : Promise.resolve(null),
      ]);

    const failedOrPartial = stats7d.fallidas + stats7d.completadasConErrores;
    const tasaErrorPorcentaje =
      stats7d.totalEjecuciones === 0
        ? 0
        : Math.round((failedOrPartial / stats7d.totalEjecuciones) * 1000) / 10;

    let estadoGeneral: 'OPERATIVO' | 'DEGRADADO' | 'CRITICO' = 'OPERATIVO';
    if (d1.status === 'error' || r2.status === 'error') {
      estadoGeneral = 'CRITICO';
    } else if (
      stats7d.fallidas > 0 ||
      commsStats.conectores.EMAIL.estado === 'DEGRADADO' ||
      commsStats.conectores.WHATSAPP.estado === 'DEGRADADO'
    ) {
      estadoGeneral = 'DEGRADADO';
    }

    return {
      timestamp,
      estadoGeneral,
      infraestructura: { d1, r2 },
      cron: {
        expresion: CRON_SCHEDULE_EXPRESSION,
        ultimaEjecucionCron: ultimaCron === null ? null : toTaskSummary(ultimaCron),
      },
      tareasBatch: {
        ultimasPorProceso: {
          RECURRING_BILLING: lastRecurring === null ? null : toTaskSummary(lastRecurring),
          PAYMENT_REMINDERS: lastReminders === null ? null : toTaskSummary(lastReminders),
          DAILY_MAINTENANCE: lastMaintenance === null ? null : toTaskSummary(lastMaintenance),
        },
        ultimos7Dias: {
          totalEjecuciones: stats7d.totalEjecuciones,
          completadas: stats7d.completadas,
          completadasConErrores: stats7d.completadasConErrores,
          fallidas: stats7d.fallidas,
          tasaErrorPorcentaje,
          duracionMediaMs: stats7d.duracionMediaMs,
        },
      },
      comunicaciones: commsStats,
      copiaSeguridad:
        latestBackup === null
          ? {
              disponible: false,
              ultimaCopia: null,
              mensaje: 'Sin copias de seguridad completadas todavía. Puede generar una desde Configuración → Copias de Seguridad.',
            }
          : {
              disponible: true,
              ultimaCopia: latestBackup,
              mensaje: `Última copia ${latestBackup.origen} completada (${latestBackup.totalTablas} tablas, ${latestBackup.totalRegistros} registros).`,
            },
    };
  }
}
