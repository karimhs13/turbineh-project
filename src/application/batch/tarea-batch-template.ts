import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { isUniqueViolation } from '../../infrastructure/db/repositories/scope-sql';
import {
  isResumableBatchTask,
  isStaleRunningBatchTask,
  type EntidadItemBatch,
  type EstadoItemBatch,
  type OrigenTareaBatch,
  type TipoProcesoBatch,
} from '../../shared/batch';
import { nowUtcIso, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type { BatchPreviewItem, BatchPreviewResponse } from '../../shared/schemas/batch';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { BatchTaskItemRecord, BatchTaskRecord, IBatchTaskRepository } from './ports';

/**
 * Error controlado lanzado únicamente en Modo Demo (`falloForzadoEnIndice`) para demostrar
 * la interrupción a mitad de lote y posterior reanudación idempotente sin duplicados (NFR-47, Q-05).
 */
export class SimulatedBatchCrashError extends Error {
  readonly index: number;
  readonly claveElemento: string;

  constructor(index: number, claveElemento: string) {
    super(
      `Interrupción simulada (Modo Demo) en el elemento #${index} para verificar reanudación idempotente (Q-05).`,
    );
    this.name = 'SimulatedBatchCrashError';
    this.index = index;
    this.claveElemento = claveElemento;
  }
}

export interface BatchExecutionRequest {
  fechaNegocio: BusinessDate;
  origen: OrigenTareaBatch;
  actor: AuthenticatedActor | null;
  ctx: RequestContext;
  /** Si se omite al reanudar, se reutiliza el valor con el que se creó la tarea (M-2). */
  enviarFacturas?: boolean | undefined;
  falloForzadoEnIndice?: number | undefined;
  resumeTaskId?: string | undefined;
}

export interface BatchItemExecutionContext {
  taskId: string;
  fechaNegocio: BusinessDate;
  origen: OrigenTareaBatch;
  actor: AuthenticatedActor | null;
  ctx: RequestContext;
  enviarFacturas: boolean;
}

export interface BatchItemOutcome {
  estado: EstadoItemBatch;
  codigoResultado: string;
  detalle: string;
  clienteId?: string | null;
  suscripcionId?: string | null;
  facturaId?: string | null;
  datos?: Record<string, unknown>;
}

export interface BatchItemMetadata {
  claveElemento: string;
  claveIdempotenciaGlobal: string;
  entidadTipo: EntidadItemBatch;
  entidadId: string;
  clienteId?: string | null;
  suscripcionId?: string | null;
  facturaId?: string | null;
  etiquetaPreview: string;
}

export interface BatchPreviewItemEvaluation {
  accionPrevista: 'PROCESAR' | 'OMITIR' | 'CON_ERROR_PREVISTO';
  detalle: string;
  advertencia?: { codigo: string; mensaje: string };
}

export interface BatchRunResult {
  tarea: BatchTaskRecord;
  alreadyCompleted: boolean;
  resumed: boolean;
  items: BatchTaskItemRecord[];
}

export interface TareaBatchTemplateDeps {
  batchRepo: IBatchTaskRepository;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

const PREVIEW_SAMPLE_LIMIT = 50;
/** Intervalo mínimo entre latidos (`updated_at`) durante el bucle; muy inferior a `BATCH_STALE_RUNNING_THRESHOLD_MS`. */
const HEARTBEAT_INTERVAL_MS = 60 * 1000;

function readStoredEnviarFacturas(task: BatchTaskRecord): boolean | undefined {
  const parametros = task.resumen?.['parametros'];
  if (typeof parametros === 'object' && parametros !== null && 'enviarFacturas' in parametros) {
    return typeof parametros.enviarFacturas === 'boolean' ? parametros.enviarFacturas : undefined;
  }
  return undefined;
}

/**
 * Patrón **Template Method** (`TareaBatchTemplate<TItem>`):
 * Define el esqueleto fijo de cualquier proceso batch idempotente y tolerante a fallos:
 * 1. Comprobación determinista de clave de idempotencia (y reanudación controlada tras fallo).
 * 2. Carga ordenada y reproducible de candidatos.
 * 3. Omisión automática de elementos ya confirmados (`EXITOSO` / `OMITIDO`) al reanudar (`NFR-47`, `Q-05`).
 * 4. Procesamiento elemento a elemento en `try/catch` aislando excepciones individuales (`FR-43`, `NFR-32`).
 * 5. Cierre determinista con recálculo de totales, persistencia de resumen y publicación de eventos en `DomainEventBus`.
 */
export abstract class TareaBatchTemplate<TItem> {
  abstract readonly tipoProceso: TipoProcesoBatch;

  protected readonly clock: Clock;
  protected readonly newId: () => string;

  constructor(protected readonly baseDeps: TareaBatchTemplateDeps) {
    this.clock = baseDeps.clock ?? (() => new Date());
    this.newId = baseDeps.idGenerator ?? (() => crypto.randomUUID());
  }

  /** Método plantilla: esqueleto fijo de ejecución idempotente (no sobrescribible por subclases). */
  async execute(request: BatchExecutionRequest): Promise<BatchRunResult> {
    const startedMs = this.clock().getTime();
    const now = nowUtcIso(this.clock);
    const claveIdempotencia = this.buildIdempotencyKey(request);
    const periodoObjetivo = this.resolveTargetPeriod(request);

    let task: BatchTaskRecord;
    let resumed = false;

    if (request.resumeTaskId !== undefined) {
      const existing = await this.baseDeps.batchRepo.findById(request.resumeTaskId);
      if (existing === null) {
        throw new NotFoundError('La tarea batch solicitada no existe.');
      }
      if (existing.tipoProceso !== this.tipoProceso) {
        throw new UnprocessableEntityError('El tipo de proceso no coincide con la tarea batch seleccionada.');
      }
      if (existing.estado === 'COMPLETADA') {
        const items = await this.baseDeps.batchRepo.findAllItems(existing.id);
        return { tarea: existing, alreadyCompleted: true, resumed: false, items };
      }
      if (existing.estado === 'EN_EJECUCION' && !isStaleRunningBatchTask(existing, startedMs)) {
        throw new ConflictError('La tarea batch ya se encuentra en ejecución en este momento.', {
          details: { conflictType: 'BATCH_TASK_RUNNING', taskId: existing.id },
        });
      }
      resumed = true;
      task = await this.resumeExistingTask(existing, request, now);
    } else {
      const existing = await this.baseDeps.batchRepo.findByIdempotencyKey(claveIdempotencia);
      if (existing !== null) {
        if (existing.estado === 'COMPLETADA') {
          const items = await this.baseDeps.batchRepo.findAllItems(existing.id);
          return { tarea: existing, alreadyCompleted: true, resumed: false, items };
        }
        if (existing.estado === 'EN_EJECUCION' && !isStaleRunningBatchTask(existing, startedMs)) {
          throw new ConflictError('Esta tarea batch ya se encuentra en ejecución.', {
            details: { conflictType: 'BATCH_TASK_RUNNING', taskId: existing.id },
          });
        }
        if (request.origen === 'MANUAL_DEMO') {
          throw new ConflictError(
            `La tarea «${existing.nombre}» ya existe en estado ${existing.estado}${existing.estado === 'EN_EJECUCION' ? ' (interrumpida)' : ''}. Utilice «Reanudar tarea» para completarla sin duplicar elementos.`,
            {
              details: {
                conflictType: 'BATCH_TASK_INCOMPLETE',
                taskId: existing.id,
                estado: existing.estado,
              },
            },
          );
        }
        // En CRON o REANUDACION se reanuda automáticamente la tarea incompleta o interrumpida (NFR-47, Q-05).
        resumed = true;
        task = await this.resumeExistingTask(existing, request, now);
      } else {
        const taskId = this.newId();
        try {
          await this.baseDeps.batchRepo.insertTask({
            id: taskId,
            nombre: this.buildTaskName(request),
            tipoProceso: this.tipoProceso,
            origen: request.origen,
            fechaNegocio: request.fechaNegocio,
            periodoObjetivo,
            claveIdempotencia,
            estado: 'EN_EJECUCION',
            fechaInicio: now,
            totalElementos: 0,
            falloForzadoEnIndice: request.falloForzadoEnIndice ?? null,
            resumen: { parametros: { enviarFacturas: request.enviarFacturas ?? true } },
            iniciadoPorUsuarioId: request.actor?.id ?? null,
            createdAt: now,
            updatedAt: now,
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError('Otra ejecución concurrente ya ha iniciado esta misma tarea batch.', {
              details: { conflictType: 'BATCH_TASK_CONCURRENT', claveIdempotencia },
            });
          }
          throw error;
        }
        const inserted = await this.baseDeps.batchRepo.findById(taskId);
        if (inserted === null) {
          throw new Error(`No se pudo cargar la tarea batch recién creada (${taskId}).`);
        }
        task = inserted;
        await this.publishEvent(
          request.actor,
          AUDIT_ACTIONS.BATCH_TASK_STARTED,
          AUDIT_ENTITIES.TAREA_BATCH,
          task.id,
          request.ctx,
          {
            after: {
              nombre: task.nombre,
              tipoProceso: task.tipoProceso,
              origen: task.origen,
              fechaNegocio: task.fechaNegocio,
              periodoObjetivo: task.periodoObjetivo,
              claveIdempotencia: task.claveIdempotencia,
            },
          },
        );
      }
    }

    // M-2: al reanudar se respeta el parámetro original de la tarea salvo que se indique explícitamente otro.
    const enviarFacturas = request.enviarFacturas ?? readStoredEnviarFacturas(task) ?? true;
    const parametros = { enviarFacturas };
    const effectiveFechaNegocio = task.fechaNegocio;
    const itemQueryRequest = { fechaNegocio: effectiveFechaNegocio, enviarFacturas };

    let eligibleItems: readonly TItem[] = [];
    let pendingProcessedInPass = 0;
    let lastHeartbeatMs = this.clock().getTime();

    try {
      // Toda la carga queda dentro del try: cualquier fallo deja la tarea FALLIDA y reanudable, nunca EN_EJECUCION.
      eligibleItems = await this.loadEligibleItems(itemQueryRequest);
      const existingItems = await this.baseDeps.batchRepo.findAllItems(task.id);
      const confirmedKeys = new Set<string>(
        existingItems
          .filter((i) => i.estado === 'EXITOSO' || i.estado === 'OMITIDO')
          .map((i) => i.claveElemento),
      );
      const existingByKey = new Map<string, BatchTaskItemRecord>(existingItems.map((i) => [i.claveElemento, i]));

      await this.baseDeps.batchRepo.updateTask(task.id, {
        totalElementos: eligibleItems.length,
        updatedAt: nowUtcIso(this.clock),
      });

      for (let index = 0; index < eligibleItems.length; index += 1) {
        const item = eligibleItems[index]!;
        const meta = this.getItemMetadata(item, itemQueryRequest);

        // NFR-47 / Q-05: omitir automáticamente los elementos ya confirmados en ejecuciones previas.
        if (confirmedKeys.has(meta.claveElemento)) {
          continue;
        }

        if (request.falloForzadoEnIndice !== undefined && pendingProcessedInPass === request.falloForzadoEnIndice) {
          throw new SimulatedBatchCrashError(pendingProcessedInPass, meta.claveElemento);
        }

        let outcome: BatchItemOutcome;
        try {
          outcome = await this.processItem(item, {
            taskId: task.id,
            fechaNegocio: effectiveFechaNegocio,
            origen: request.origen,
            actor: request.actor,
            ctx: request.ctx,
            enviarFacturas,
          });
        } catch (error) {
          // FR-43 / NFR-32 / RB-11: aislar cualquier fallo no fatal por elemento sin detener el lote.
          outcome = {
            estado: 'FALLIDO',
            codigoResultado: 'ERROR_INESPERADO',
            detalle: error instanceof Error ? error.message : String(error),
          };
        }

        const processedAt = nowUtcIso(this.clock);
        const existingItem = existingByKey.get(meta.claveElemento);
        const itemId = existingItem?.id ?? this.newId();
        const clienteId = outcome.clienteId !== undefined ? outcome.clienteId : (meta.clienteId ?? null);
        const suscripcionId = outcome.suscripcionId !== undefined ? outcome.suscripcionId : (meta.suscripcionId ?? null);
        const facturaId = outcome.facturaId !== undefined ? outcome.facturaId : (meta.facturaId ?? null);
        await this.baseDeps.batchRepo.upsertItem({
          id: itemId,
          tareaBatchId: task.id,
          claveElemento: meta.claveElemento,
          claveIdempotenciaGlobal: meta.claveIdempotenciaGlobal,
          orden: index + 1,
          entidadTipo: meta.entidadTipo,
          entidadId: meta.entidadId,
          clienteId,
          suscripcionId,
          facturaId,
          estado: outcome.estado,
          codigoResultado: outcome.codigoResultado,
          detalle: outcome.detalle,
          datos: outcome.datos ?? null,
          procesadoEn: processedAt,
        });

        if (outcome.estado === 'FALLIDO') {
          await this.publishEvent(
            request.actor,
            AUDIT_ACTIONS.BATCH_ITEM_FAILED,
            AUDIT_ENTITIES.TAREA_BATCH_ITEM,
            itemId,
            request.ctx,
            {
              after: {
                tareaBatchId: task.id,
                tipoProceso: this.tipoProceso,
                claveElemento: meta.claveElemento,
                entidadTipo: meta.entidadTipo,
                entidadId: meta.entidadId,
                clienteId,
                suscripcionId,
                facturaId,
                codigoResultado: outcome.codigoResultado,
                detalle: outcome.detalle,
              },
              motivo: outcome.detalle,
            },
          );
        }

        pendingProcessedInPass += 1;

        // Latido periódico: una ejecución viva nunca se confunde con una interrumpida (M-4, NFR-47).
        const nowMs = this.clock().getTime();
        if (nowMs - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
          lastHeartbeatMs = nowMs;
          await this.baseDeps.batchRepo.updateTask(task.id, { updatedAt: nowUtcIso(this.clock) });
        }
      }
    } catch (error) {
      const finishedAt = nowUtcIso(this.clock);
      const duracionMs = Math.max(0, this.clock().getTime() - startedMs);
      const persistedItems = await this.baseDeps.batchRepo.findAllItems(task.id);
      const counts = countItemStatuses(persistedItems);
      const motivoFallo =
        error instanceof SimulatedBatchCrashError
          ? error.message
          : `Fallo fatal en la ejecución batch: ${error instanceof Error ? error.message : String(error)}`;

      const failedTask = await this.baseDeps.batchRepo.updateTask(task.id, {
        estado: 'FALLIDA',
        fechaFin: finishedAt,
        duracionMs,
        totalElementos: eligibleItems.length,
        elementosProcesados: persistedItems.length,
        elementosExitosos: counts.exitosos,
        elementosOmitidos: counts.omitidos,
        elementosFallidos: counts.fallidos,
        motivoFalloGlobal: motivoFallo,
        resumen: { ...this.buildSummary(persistedItems), parametros },
        updatedAt: finishedAt,
      });

      await this.publishEvent(
        request.actor,
        AUDIT_ACTIONS.BATCH_TASK_FAILED,
        AUDIT_ENTITIES.TAREA_BATCH,
        task.id,
        request.ctx,
        {
          after: {
            estado: 'FALLIDA',
            claveIdempotencia: failedTask.claveIdempotencia,
            totalElementos: failedTask.totalElementos,
            elementosProcesados: failedTask.elementosProcesados,
            elementosExitosos: failedTask.elementosExitosos,
            elementosOmitidos: failedTask.elementosOmitidos,
            elementosFallidos: failedTask.elementosFallidos,
            duracionMs,
          },
          motivo: motivoFallo,
        },
      );

      return { tarea: failedTask, alreadyCompleted: false, resumed, items: persistedItems };
    }

    // Cierre determinista recalculando desde los elementos realmente persistidos.
    const finishedAt = nowUtcIso(this.clock);
    const duracionMs = Math.max(0, this.clock().getTime() - startedMs);
    const persistedItems = await this.baseDeps.batchRepo.findAllItems(task.id);
    const counts = countItemStatuses(persistedItems);
    const finalEstado = counts.fallidos > 0 ? 'COMPLETADA_CON_ERRORES' : 'COMPLETADA';
    const resumen = { ...this.buildSummary(persistedItems), parametros };

    const completedTask = await this.baseDeps.batchRepo.updateTask(task.id, {
      estado: finalEstado,
      fechaFin: finishedAt,
      duracionMs,
      totalElementos: eligibleItems.length,
      elementosProcesados: persistedItems.length,
      elementosExitosos: counts.exitosos,
      elementosOmitidos: counts.omitidos,
      elementosFallidos: counts.fallidos,
      motivoFalloGlobal: null,
      resumen,
      updatedAt: finishedAt,
    });

    await this.publishEvent(
      request.actor,
      finalEstado === 'COMPLETADA'
        ? AUDIT_ACTIONS.BATCH_TASK_COMPLETED
        : AUDIT_ACTIONS.BATCH_TASK_COMPLETED_WITH_ERRORS,
      AUDIT_ENTITIES.TAREA_BATCH,
      task.id,
      request.ctx,
      {
        after: {
          estado: finalEstado,
          claveIdempotencia: completedTask.claveIdempotencia,
          totalElementos: completedTask.totalElementos,
          elementosProcesados: completedTask.elementosProcesados,
          elementosExitosos: completedTask.elementosExitosos,
          elementosOmitidos: completedTask.elementosOmitidos,
          elementosFallidos: completedTask.elementosFallidos,
          duracionMs,
          resumen,
        },
      },
    );

    return { tarea: completedTask, alreadyCompleted: false, resumed, items: persistedItems };
  }

  /** Marca una tarea incompleta (o interrumpida) como `EN_EJECUCION`, incrementa reintentos y audita la reanudación. */
  private async resumeExistingTask(
    existing: BatchTaskRecord,
    request: BatchExecutionRequest,
    now: string,
  ): Promise<BatchTaskRecord> {
    const interrumpida = existing.estado === 'EN_EJECUCION';
    const task = await this.baseDeps.batchRepo.updateTask(existing.id, {
      origen: request.origen,
      estado: 'EN_EJECUCION',
      numeroReintentos: existing.numeroReintentos + 1,
      falloForzadoEnIndice: request.falloForzadoEnIndice ?? null,
      motivoFalloGlobal: null,
      updatedAt: now,
    });
    await this.publishEvent(
      request.actor,
      AUDIT_ACTIONS.BATCH_TASK_RESUMED,
      AUDIT_ENTITIES.TAREA_BATCH,
      task.id,
      request.ctx,
      {
        before: { estado: existing.estado, numeroReintentos: existing.numeroReintentos },
        after: {
          estado: task.estado,
          numeroReintentos: task.numeroReintentos,
          claveIdempotencia: task.claveIdempotencia,
          fechaNegocio: task.fechaNegocio,
          interrumpidaSinLatido: interrumpida,
        },
        ...(interrumpida
          ? { motivo: `Tarea EN_EJECUCION sin latido desde ${existing.updatedAt}; se considera interrumpida por caída (NFR-47).` }
          : {}),
      },
    );
    return task;
  }

  /** Previsualización sin efectos secundarios en D1, R2 ni canales externos (FR-81). */
  async preview(
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<BatchPreviewResponse> {
    const claveIdempotencia = this.buildIdempotencyKey(request);
    const periodoObjetivo = this.resolveTargetPeriod(request);
    const existing = await this.baseDeps.batchRepo.findByIdempotencyKey(claveIdempotencia);

    const existingItems = existing !== null ? await this.baseDeps.batchRepo.findAllItems(existing.id) : [];
    const confirmedKeys = new Set<string>(
      existingItems
        .filter((i) => i.estado === 'EXITOSO' || i.estado === 'OMITIDO')
        .map((i) => i.claveElemento),
    );

    const yaCompletada = existing !== null && existing.estado === 'COMPLETADA';
    const requiereReanudacion = existing !== null && isResumableBatchTask(existing, this.clock().getTime());

    const eligibleItems = await this.loadEligibleItems(request);

    let estimacionProcesar = 0;
    let estimacionOmitir = 0;
    let estimacionAdvertencias = 0;
    const advertencias: Array<{ codigo: string; mensaje: string }> = [];
    const muestraElementos: BatchPreviewItem[] = [];

    if (yaCompletada) {
      advertencias.push({
        codigo: 'TAREA_YA_COMPLETADA',
        mensaje: `La tarea con clave ${claveIdempotencia} ya está COMPLETADA; una nueva ejecución devolverá el resultado existente sin duplicar documentos.`,
      });
    } else if (requiereReanudacion) {
      advertencias.push({
        codigo: 'TAREA_REQUIERE_REANUDACION',
        mensaje: `La tarea con clave ${claveIdempotencia} está en estado ${existing.estado}${existing.estado === 'EN_EJECUCION' ? ' sin actividad reciente (interrumpida)' : ''}; al reanudarla se omitirán los ${confirmedKeys.size} elementos ya confirmados.`,
      });
    } else if (existing !== null && existing.estado === 'EN_EJECUCION') {
      advertencias.push({
        codigo: 'TAREA_EN_EJECUCION',
        mensaje: `La tarea con clave ${claveIdempotencia} está actualmente en ejecución.`,
      });
    }

    for (const item of eligibleItems) {
      const meta = this.getItemMetadata(item, request);
      let evalResult: BatchPreviewItemEvaluation;

      if (yaCompletada || confirmedKeys.has(meta.claveElemento)) {
        evalResult = {
          accionPrevista: 'OMITIR',
          detalle: 'Ya procesado y confirmado en una ejecución anterior de esta tarea (se omitirá por idempotencia).',
        };
      } else {
        evalResult = await this.evaluatePreviewItem(item, request);
      }

      if (evalResult.accionPrevista === 'PROCESAR') {
        estimacionProcesar += 1;
      } else if (evalResult.accionPrevista === 'OMITIR') {
        estimacionOmitir += 1;
      } else {
        estimacionAdvertencias += 1;
      }

      if (evalResult.advertencia !== undefined && advertencias.length < 25) {
        advertencias.push(evalResult.advertencia);
      }

      if (muestraElementos.length < PREVIEW_SAMPLE_LIMIT) {
        muestraElementos.push({
          claveElemento: meta.claveElemento,
          entidadTipo: meta.entidadTipo,
          entidadId: meta.entidadId,
          etiqueta: meta.etiquetaPreview,
          accionPrevista: evalResult.accionPrevista,
          detalle: evalResult.detalle,
        });
      }
    }

    return {
      tipoProceso: this.tipoProceso,
      fechaNegocio: request.fechaNegocio,
      periodoObjetivo,
      claveIdempotencia,
      tareaExistente:
        existing === null
          ? null
          : {
              id: existing.id,
              estado: existing.estado,
              elementosExitosos: existing.elementosExitosos,
              elementosOmitidos: existing.elementosOmitidos,
              elementosFallidos: existing.elementosFallidos,
            },
      requiereReanudacion,
      yaCompletada,
      totalCandidatos: eligibleItems.length,
      estimacionProcesar,
      estimacionOmitir,
      estimacionAdvertencias,
      advertencias,
      muestraElementos,
    };
  }

  protected async publishEvent(
    actor: AuthenticatedActor | null,
    type: string,
    entidad: string,
    id: string | null,
    ctx: RequestContext,
    data: { before?: unknown; after?: unknown; motivo?: string | null },
  ): Promise<void> {
    await this.baseDeps.eventBus.publish({
      type,
      occurredAt: nowUtcIso(this.clock),
      actor: actor === null ? null : actorToEventActor(actor),
      entity: { tipo: entidad, id },
      ...(data.before === undefined ? {} : { before: data.before }),
      ...(data.after === undefined ? {} : { after: data.after }),
      motivo: data.motivo ?? null,
      context: toEventContext(ctx),
    });
  }

  // Hooks abstractos implementados por cada subclase concreta:
  protected abstract buildTaskName(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string;
  protected abstract buildIdempotencyKey(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string;
  protected abstract resolveTargetPeriod(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string | null;
  protected abstract loadEligibleItems(
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<readonly TItem[]>;
  protected abstract getItemMetadata(
    item: TItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio'>,
  ): BatchItemMetadata;
  protected abstract evaluatePreviewItem(
    item: TItem,
    request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>,
  ): Promise<BatchPreviewItemEvaluation>;
  protected abstract processItem(item: TItem, context: BatchItemExecutionContext): Promise<BatchItemOutcome>;
  protected buildSummary(_items: readonly BatchTaskItemRecord[]): Record<string, unknown> {
    return {};
  }
}

function countItemStatuses(items: readonly BatchTaskItemRecord[]): {
  exitosos: number;
  omitidos: number;
  fallidos: number;
} {
  let exitosos = 0;
  let omitidos = 0;
  let fallidos = 0;
  for (const item of items) {
    if (item.estado === 'EXITOSO') exitosos += 1;
    else if (item.estado === 'OMITIDO') omitidos += 1;
    else fallidos += 1;
  }
  return { exitosos, omitidos, fallidos };
}
