import { describe, expect, it } from 'vitest';
import type {
  BatchTaskInsert,
  BatchTaskItemRecord,
  BatchTaskItemUpsert,
  BatchTaskRecord,
  BatchTaskUpdate,
  IBatchTaskRepository,
  ListBatchTasksFilter,
} from '../../src/application/batch/ports';
import {
  TareaBatchTemplate,
  type BatchExecutionRequest,
  type BatchItemExecutionContext,
  type BatchItemMetadata,
  type BatchItemOutcome,
  type BatchPreviewItemEvaluation,
} from '../../src/application/batch/tarea-batch-template';
import type { DomainEvent, IDomainEventBus } from '../../src/application/events/domain-event';
import type { EstadoItemBatch, TipoProcesoBatch } from '../../src/shared/batch';
import { parseBusinessDate } from '../../src/shared/datetime';
import { ConflictError } from '../../src/shared/errors';
import type { BatchDeliveriesSummary } from '../../src/shared/schemas/batch';

class InMemoryBatchRepository implements IBatchTaskRepository {
  readonly tasks = new Map<string, BatchTaskRecord>();
  readonly items = new Map<string, Map<string, BatchTaskItemRecord>>();

  async findById(id: string): Promise<BatchTaskRecord | null> {
    return this.tasks.get(id) ?? null;
  }

  async findByIdempotencyKey(claveIdempotencia: string): Promise<BatchTaskRecord | null> {
    for (const task of this.tasks.values()) {
      if (task.claveIdempotencia === claveIdempotencia) return task;
    }
    return null;
  }

  async findLatestByProcess(tipoProceso: TipoProcesoBatch): Promise<BatchTaskRecord | null> {
    const all = [...this.tasks.values()].filter((t) => t.tipoProceso === tipoProceso);
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  }

  async findLatestCron(): Promise<BatchTaskRecord | null> {
    const all = [...this.tasks.values()].filter((t) => t.origen === 'CRON');
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  }

  async list(filter: ListBatchTasksFilter): Promise<{ items: BatchTaskRecord[]; total: number }> {
    const all = [...this.tasks.values()];
    return { items: all.slice(filter.offset, filter.offset + filter.limit), total: all.length };
  }

  async insertTask(record: BatchTaskInsert): Promise<void> {
    this.tasks.set(record.id, {
      ...record,
      fechaFin: null,
      duracionMs: null,
      numeroReintentos: 0,
      elementosProcesados: 0,
      elementosExitosos: 0,
      elementosOmitidos: 0,
      elementosFallidos: 0,
      motivoFalloGlobal: null,
      resumen: record.resumen ?? null,
      iniciadoPorNombre: null,
    });
    this.items.set(record.id, new Map());
  }

  async updateTask(id: string, changes: BatchTaskUpdate): Promise<BatchTaskRecord> {
    const current = this.tasks.get(id)!;
    const updated: BatchTaskRecord = {
      ...current,
      ...changes,
    };
    this.tasks.set(id, updated);
    return updated;
  }

  async listItems(
    tareaBatchId: string,
    filter: { estadoItem?: EstadoItemBatch | undefined; limit: number; offset: number },
  ): Promise<{ items: BatchTaskItemRecord[]; total: number }> {
    const all = await this.findAllItems(tareaBatchId);
    const filtered = filter.estadoItem ? all.filter((i) => i.estado === filter.estadoItem) : all;
    return { items: filtered.slice(filter.offset, filter.offset + filter.limit), total: filtered.length };
  }

  async findAllItems(tareaBatchId: string): Promise<BatchTaskItemRecord[]> {
    const map = this.items.get(tareaBatchId);
    if (!map) return [];
    return [...map.values()].sort((a, b) => a.orden - b.orden);
  }

  async upsertItem(item: BatchTaskItemUpsert): Promise<void> {
    let map = this.items.get(item.tareaBatchId);
    if (!map) {
      map = new Map();
      this.items.set(item.tareaBatchId, map);
    }
    map.set(item.claveElemento, {
      ...item,
      clienteNombre: null,
      facturaNumero: null,
    });
  }

  async countDeliveriesSummary(): Promise<BatchDeliveriesSummary> {
    return { total: 0, entregados: 0, enviados: 0, pendientes: 0, aplazados: 0, fallidos: 0 };
  }
}

class RecordingEventBus implements IDomainEventBus {
  readonly events: DomainEvent[] = [];
  subscribe(): () => void {
    return () => undefined;
  }
  async publish(event: DomainEvent): Promise<void> {
    this.events.push(event);
  }
}

interface SyntheticItem {
  id: string;
  shouldThrow?: boolean;
}

class SyntheticBatch extends TareaBatchTemplate<SyntheticItem> {
  readonly tipoProceso = 'DAILY_MAINTENANCE' as const;
  readonly processedIds: string[] = [];
  readonly enviarFacturasSeen: boolean[] = [];
  /** Permite simular un fallo de infraestructura al cargar candidatos (p. ej. error transitorio de D1). */
  failLoading = false;
  /** Ids que lanzan excepción (mutable para simular que el problema se corrige antes de reanudar). */
  readonly failingIds: Set<string>;

  constructor(
    repo: IBatchTaskRepository,
    eventBus: IDomainEventBus,
    private readonly candidates: readonly SyntheticItem[],
    clock?: () => Date,
  ) {
    super({ batchRepo: repo, eventBus, ...(clock === undefined ? {} : { clock }) });
    this.failingIds = new Set(candidates.filter((c) => c.shouldThrow === true).map((c) => c.id));
  }

  protected override buildTaskName(req: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return `Sintético — ${req.fechaNegocio}`;
  }

  protected override buildIdempotencyKey(req: Pick<BatchExecutionRequest, 'fechaNegocio'>): string {
    return `DAILY_MAINTENANCE:${req.fechaNegocio}`;
  }

  protected override resolveTargetPeriod(): null {
    return null;
  }

  protected override async loadEligibleItems(): Promise<readonly SyntheticItem[]> {
    if (this.failLoading) {
      throw new Error('D1_ERROR: database is temporarily unavailable');
    }
    return this.candidates;
  }

  protected override getItemMetadata(item: SyntheticItem): BatchItemMetadata {
    return {
      claveElemento: `ITEM:${item.id}`,
      claveIdempotenciaGlobal: `SYNTH:${item.id}`,
      entidadTipo: 'FACTURA',
      entidadId: item.id,
      etiquetaPreview: `Elemento ${item.id}`,
    };
  }

  protected override async evaluatePreviewItem(): Promise<BatchPreviewItemEvaluation> {
    return { accionPrevista: 'PROCESAR', detalle: 'Procesar elemento sintético' };
  }

  protected override async processItem(
    item: SyntheticItem,
    ctx: BatchItemExecutionContext,
  ): Promise<BatchItemOutcome> {
    this.processedIds.push(item.id);
    this.enviarFacturasSeen.push(ctx.enviarFacturas);
    if (this.failingIds.has(item.id)) {
      throw new Error(`Fallo aislado en ${item.id}`);
    }
    return {
      estado: 'EXITOSO',
      codigoResultado: 'FACTURA_MARCADA_VENCIDA',
      detalle: `Procesado ${item.id}`,
    };
  }
}

const dummyCtx = { requestId: 'req-1', ipOrigen: null, userAgent: 'vitest' };

describe('SLICE-08 — Patrón Template Method (TareaBatchTemplate)', () => {
  it('ejecución limpia completa todos los elementos y la segunda ejecución devuelve alreadyCompleted sin re-ejecutar', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);

    const first = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-10'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
    });

    expect(first.alreadyCompleted).toBe(false);
    expect(first.tarea.estado).toBe('COMPLETADA');
    expect(first.tarea.elementosExitosos).toBe(3);
    expect(first.tarea.elementosFallidos).toBe(0);
    expect(batch.processedIds).toEqual(['a', 'b', 'c']);

    const second = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-10'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
    });

    expect(second.alreadyCompleted).toBe(true);
    expect(second.tarea.id).toBe(first.tarea.id);
    expect(batch.processedIds).toEqual(['a', 'b', 'c']);
  });

  it('aísla excepciones individuales por elemento sin detener el lote (FR-43, FR-35)', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [
      { id: '1' },
      { id: '2', shouldThrow: true },
      { id: '3' },
      { id: '4' },
    ]);

    const res = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-11'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
    });

    expect(res.tarea.estado).toBe('COMPLETADA_CON_ERRORES');
    expect(res.tarea.elementosExitosos).toBe(3);
    expect(res.tarea.elementosFallidos).toBe(1);
    expect(res.items.find((i) => i.entidadId === '2')?.estado).toBe('FALLIDO');
    expect(bus.events.some((e) => e.type === 'BATCH_ITEM_FAILED')).toBe(true);
    expect(bus.events.some((e) => e.type === 'BATCH_TASK_COMPLETED_WITH_ERRORS')).toBe(true);
  });

  it('falloForzadoEnIndice: 2 interrumpe dejando 0..1 persistidos (FALLIDA) y al reanudar procesa solo 2..3 (NFR-47, Q-05)', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [{ id: '0' }, { id: '1' }, { id: '2' }, { id: '3' }]);

    const first = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-12'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
      falloForzadoEnIndice: 2,
    });

    expect(first.tarea.estado).toBe('FALLIDA');
    expect(first.tarea.elementosExitosos).toBe(2);
    expect(first.tarea.motivoFalloGlobal).toContain('elemento #2');
    expect(batch.processedIds).toEqual(['0', '1']);

    // Reanudar omite 0 y 1 y procesa únicamente 2 y 3
    const resumed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-12'),
      origen: 'REANUDACION',
      actor: null,
      ctx: dummyCtx,
      resumeTaskId: first.tarea.id,
    });

    expect(resumed.resumed).toBe(true);
    expect(resumed.tarea.estado).toBe('COMPLETADA');
    expect(resumed.tarea.numeroReintentos).toBe(1);
    expect(resumed.tarea.elementosExitosos).toBe(4);
    expect(batch.processedIds).toEqual(['0', '1', '2', '3']);
  });

  it('lanza 409 ConflictError si la tarea ya está EN_EJECUCION', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    await repo.insertTask({
      id: 'running-task-1',
      nombre: 'En curso',
      tipoProceso: 'DAILY_MAINTENANCE',
      origen: 'MANUAL_DEMO',
      fechaNegocio: parseBusinessDate('2027-01-13'),
      periodoObjetivo: null,
      claveIdempotencia: 'DAILY_MAINTENANCE:2027-01-13',
      estado: 'EN_EJECUCION',
      fechaInicio: '2027-01-13T02:00:00.000Z',
      totalElementos: 2,
      falloForzadoEnIndice: null,
      iniciadoPorUsuarioId: null,
      createdAt: '2027-01-13T02:00:00.000Z',
      updatedAt: '2027-01-13T02:00:00.000Z',
    });

    // Reloj fijo 5 min después del último latido: la tarea sigue viva (no supera el umbral de interrupción).
    const batch = new SyntheticBatch(repo, bus, [{ id: 'a' }], () => new Date('2027-01-13T02:05:00.000Z'));

    await expect(
      batch.execute({
        fechaNegocio: parseBusinessDate('2027-01-13'),
        origen: 'MANUAL_DEMO',
        actor: null,
        ctx: dummyCtx,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
  it('un fallo al cargar candidatos deja la tarea FALLIDA (nunca bloqueada en EN_EJECUCION) y la reanudación la completa (NFR-47)', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [{ id: 'a' }, { id: 'b' }]);
    batch.failLoading = true;

    const failed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-14'),
      origen: 'CRON',
      actor: null,
      ctx: dummyCtx,
    });

    expect(failed.tarea.estado).toBe('FALLIDA');
    expect(failed.tarea.motivoFalloGlobal).toContain('D1_ERROR');
    expect(failed.tarea.totalElementos).toBe(0);
    expect(batch.processedIds).toEqual([]);
    expect(bus.events.some((e) => e.type === 'BATCH_TASK_FAILED')).toBe(true);

    batch.failLoading = false;
    const resumed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-14'),
      origen: 'REANUDACION',
      actor: null,
      ctx: dummyCtx,
      resumeTaskId: failed.tarea.id,
    });

    expect(resumed.resumed).toBe(true);
    expect(resumed.tarea.id).toBe(failed.tarea.id);
    expect(resumed.tarea.estado).toBe('COMPLETADA');
    expect(resumed.tarea.numeroReintentos).toBe(1);
    expect(resumed.tarea.elementosExitosos).toBe(2);
    expect(batch.processedIds).toEqual(['a', 'b']);
  });

  it('reanudar COMPLETADA_CON_ERRORES reintenta solo el elemento FALLIDO actualizando su misma fila', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [{ id: '1' }, { id: '2', shouldThrow: true }, { id: '3' }]);

    const first = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-15'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
    });
    expect(first.tarea.estado).toBe('COMPLETADA_CON_ERRORES');
    const failedRow = first.items.find((i) => i.entidadId === '2')!;
    expect(failedRow.estado).toBe('FALLIDO');

    // M-1: el evento BATCH_ITEM_FAILED referencia el id real del TareaBatchItem persistido, no el de la entidad.
    const itemFailedEvent = bus.events.find((e) => e.type === 'BATCH_ITEM_FAILED')!;
    expect(itemFailedEvent.entity).toEqual({ tipo: 'TareaBatchItem', id: failedRow.id });

    batch.failingIds.clear();
    const resumed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-15'),
      origen: 'REANUDACION',
      actor: null,
      ctx: dummyCtx,
      resumeTaskId: first.tarea.id,
    });

    expect(resumed.tarea.estado).toBe('COMPLETADA');
    expect(resumed.tarea.elementosExitosos).toBe(3);
    expect(resumed.tarea.elementosFallidos).toBe(0);
    expect(resumed.items).toHaveLength(3);
    const retriedRow = resumed.items.find((i) => i.entidadId === '2')!;
    expect(retriedRow.id).toBe(failedRow.id);
    expect(retriedRow.estado).toBe('EXITOSO');
    // 1 y 3 ya confirmados no se re-procesan; solo se reintenta 2.
    expect(batch.processedIds).toEqual(['1', '2', '3', '2']);
  });

  it('al reanudar sin indicar enviarFacturas se respeta el parámetro original de la tarea (M-2)', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const batch = new SyntheticBatch(repo, bus, [{ id: 'x' }, { id: 'y' }]);

    const failed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-16'),
      origen: 'MANUAL_DEMO',
      actor: null,
      ctx: dummyCtx,
      enviarFacturas: false,
      falloForzadoEnIndice: 1,
    });
    expect(failed.tarea.estado).toBe('FALLIDA');
    expect(failed.tarea.resumen?.['parametros']).toEqual({ enviarFacturas: false });

    const resumed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-16'),
      origen: 'REANUDACION',
      actor: null,
      ctx: dummyCtx,
      resumeTaskId: failed.tarea.id,
    });
    expect(resumed.tarea.estado).toBe('COMPLETADA');
    expect(batch.enviarFacturasSeen).toEqual([false, false]);
  });

  it('una tarea EN_EJECUCION sin latido durante más de 15 min se considera interrumpida: CRON la reanuda y MANUAL_DEMO invita a reanudar (M-4)', async () => {
    const repo = new InMemoryBatchRepository();
    const bus = new RecordingEventBus();
    const insertRunning = async (id: string, fecha: string, updatedAt: string): Promise<void> => {
      await repo.insertTask({
        id,
        nombre: 'Interrumpida',
        tipoProceso: 'DAILY_MAINTENANCE',
        origen: 'CRON',
        fechaNegocio: parseBusinessDate(fecha),
        periodoObjetivo: null,
        claveIdempotencia: `DAILY_MAINTENANCE:${fecha}`,
        estado: 'EN_EJECUCION',
        fechaInicio: updatedAt,
        totalElementos: 2,
        falloForzadoEnIndice: null,
        iniciadoPorUsuarioId: null,
        createdAt: updatedAt,
        updatedAt,
      });
    };
    const clock = (): Date => new Date('2027-01-17T03:00:00.000Z');

    // Latido hace 14 min → sigue considerándose viva (409 BATCH_TASK_RUNNING).
    await insertRunning('alive', '2027-01-16', '2027-01-17T02:46:00.000Z');
    const aliveBatch = new SyntheticBatch(repo, bus, [{ id: 'a' }], clock);
    await expect(
      aliveBatch.execute({ fechaNegocio: parseBusinessDate('2027-01-16'), origen: 'CRON', actor: null, ctx: dummyCtx }),
    ).rejects.toMatchObject({ details: { conflictType: 'BATCH_TASK_RUNNING' } });

    // Latido hace 60 min → interrumpida por caída real.
    await insertRunning('stale', '2027-01-17', '2027-01-17T02:00:00.000Z');
    const batch = new SyntheticBatch(repo, bus, [{ id: 'a' }, { id: 'b' }], clock);

    await expect(
      batch.execute({ fechaNegocio: parseBusinessDate('2027-01-17'), origen: 'MANUAL_DEMO', actor: null, ctx: dummyCtx }),
    ).rejects.toMatchObject({ details: { conflictType: 'BATCH_TASK_INCOMPLETE', taskId: 'stale' } });

    const preview = await batch.preview({ fechaNegocio: parseBusinessDate('2027-01-17') });
    expect(preview.requiereReanudacion).toBe(true);

    const resumed = await batch.execute({
      fechaNegocio: parseBusinessDate('2027-01-17'),
      origen: 'CRON',
      actor: null,
      ctx: dummyCtx,
    });
    expect(resumed.resumed).toBe(true);
    expect(resumed.tarea.id).toBe('stale');
    expect(resumed.tarea.estado).toBe('COMPLETADA');
    expect(resumed.tarea.numeroReintentos).toBe(1);
    expect(bus.events.some((e) => e.type === 'BATCH_TASK_RESUMED' && e.entity.id === 'stale')).toBe(true);
  });
});
