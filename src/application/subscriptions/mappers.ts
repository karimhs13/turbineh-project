import { requiresIndependentApprover } from '../../domain/subscriptions/proposal-rules';
import { Suscripcion } from '../../domain/subscriptions/suscripcion';
import type { ProrrateoResult } from '../../domain/subscriptions/prorrateo-strategy';
import type { HistoricoTarifaPublic, PriceProposalPublic, ProrrateoResultDto } from '../../shared/schemas/subscriptions';
import type { RequestContext } from '../security/types';
import type { EventContext } from '../events/domain-event';
import type { HistoryView, ProposalView, SubscriptionChanges, SubscriptionRecord } from './ports';

/** Reconstruye la entidad de dominio (patrón State) a partir del registro persistido. */
export function toSuscripcionEntity(record: SubscriptionRecord): Suscripcion {
  return new Suscripcion({
    id: record.id,
    estado: record.estado,
    fechaInicio: record.fechaInicio,
    fechaFin: record.fechaFin,
    fechaBajaEfectiva: record.fechaBajaEfectiva,
    fechaPausaInicio: record.fechaPausaInicio,
    fechaReactivacionPrevista: record.fechaReactivacionPrevista,
    motivoPausa: record.motivoPausa,
    avisoReactivacionEmitidoEn: record.avisoReactivacionEmitidoEn,
    motivoEstado: record.motivoEstado,
    conservaRecobroPendiente: record.conservaRecobroPendiente,
  });
}

export function toProrrateoDto(result: ProrrateoResult): ProrrateoResultDto {
  return {
    estrategia: result.estrategia === 'SIN_PRORRATEO' ? 'SIN_PRORRATEO' : 'DIAS_REALES',
    aplicaProrrateo: result.aplicaProrrateo,
    importeProrrateadoCents: result.importeProrrateadoCents,
    tarifaMensualCents: result.tarifaMensualCents,
    divisa: result.divisa,
    fechaInicio: result.fechaInicio,
    fechaFinPeriodoInicial: result.fechaFinPeriodoInicial,
    fechaInicioCicloOrdinario: result.fechaInicioCicloOrdinario,
    diasFacturados: result.diasFacturados,
    diasTotalesMes: result.diasTotalesMes,
    esUltimoDiaMes: result.esUltimoDiaMes,
    formulaLegible: result.formulaLegible,
    desglose: result.desglose,
  };
}

/** Campos persistidos del prorrateo inicial (RB-17, NFR-36). */
export function prorrateoChanges(result: ProrrateoResult): Required<
  Pick<SubscriptionChanges, 'prorrateoInicialCents' | 'prorrateoDiasFacturados' | 'prorrateoDiasMes' | 'prorrateoFormula'>
> {
  return {
    prorrateoInicialCents: result.importeProrrateadoCents,
    prorrateoDiasFacturados: result.diasFacturados,
    prorrateoDiasMes: result.diasTotalesMes,
    prorrateoFormula: result.formulaLegible,
  };
}

export function toHistoryPublic(h: HistoryView): HistoricoTarifaPublic {
  return {
    id: h.id,
    suscripcionId: h.suscripcionId,
    tramoAnualId: h.tramoAnualId,
    tramoNombre: h.tramoNombre,
    fechaInicioVigencia: h.fechaInicioVigencia,
    fechaFinVigencia: h.fechaFinVigencia,
    importeTarifaCents: h.importeTarifaCents,
    divisa: h.divisa,
    motivoCambio: h.motivoCambio,
    propuestaAjusteId: h.propuestaAjusteId,
    registradoPor: h.registradoPor,
    createdAt: h.createdAt,
  };
}

export function toProposalPublic(p: ProposalView): PriceProposalPublic {
  return {
    id: p.id,
    suscripcionId: p.suscripcionId,
    clienteId: p.clienteId,
    clienteNombre: p.clienteNombre,
    planNombre: p.planNombre,
    origen: p.origen,
    tramoActualId: p.tramoActualId,
    tramoActualNombre: p.tramoActualNombre,
    tramoPropuestoId: p.tramoPropuestoId,
    tramoPropuestoNombre: p.tramoPropuestoNombre,
    fechaSolicitud: p.fechaSolicitud,
    fechaVigenciaAplicacion: p.fechaVigenciaAplicacion,
    importeAnteriorCents: p.importeAnteriorCents,
    importePropuestoCents: p.importePropuestoCents,
    diferenciaCents: p.diferenciaCents,
    divisa: p.divisa,
    volumenFacturacionAnualCents: p.volumenFacturacionAnualCents,
    fuenteFacturacion: p.fuenteFacturacion,
    esRetroactiva: p.esRetroactiva,
    requiereRegularizacion: p.requiereRegularizacion,
    regularizacionConfirmada: p.regularizacionConfirmada,
    requiereAprobadorIndependiente: requiresIndependentApprover(p),
    motivo: p.motivo,
    estado: p.estado,
    solicitadoPor: p.solicitadoPor,
    evaluadoPor: p.evaluadoPor,
    fechaEvaluacion: p.fechaEvaluacion,
    comentariosEvaluacion: p.comentariosEvaluacion,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

/** Contexto de correlación para eventos que también pueden originarse sin petición HTTP. */
export function eventContextOf(ctx: RequestContext | null): EventContext {
  return { requestId: ctx?.requestId ?? null, ipOrigen: ctx?.ipOrigen ?? null };
}
