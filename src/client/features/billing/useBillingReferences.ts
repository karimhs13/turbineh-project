import { useEffect, useState } from 'react';
import type { BillingConfigPublic, CategoriaFacturaPublic, CentroCostePublic, ConceptoCatalogoPublic } from '../../../shared/schemas/billing-catalog';
import type { ClientDetail } from '../../../shared/schemas/clients';
import { toClientError, type ApiClientError } from '../../api/client';
import { getClient } from '../../api/clients';
import { getBillingConfig, listCategories, listConcepts, listCostCenters } from '../../api/billing';

export interface BillingReferences {
  config: BillingConfigPublic | null;
  categories: CategoriaFacturaPublic[];
  concepts: ConceptoCatalogoPublic[];
  catalogError: ApiClientError | null;
  client: ClientDetail | null;
  clientLoading: boolean;
  clientError: ApiClientError | null;
  costCenters: CentroCostePublic[];
}

/**
 * Datos de referencia de los formularios de factura y presupuesto: configuración del emisor (plazo y umbrales),
 * categorías, catálogo de conceptos y, por cliente, su ficha (divisa, plazo pactado) y centros de coste.
 */
export function useBillingReferences(clienteId: string): BillingReferences {
  const [config, setConfig] = useState<BillingConfigPublic | null>(null);
  const [categories, setCategories] = useState<CategoriaFacturaPublic[]>([]);
  const [concepts, setConcepts] = useState<ConceptoCatalogoPublic[]>([]);
  const [catalogError, setCatalogError] = useState<ApiClientError | null>(null);
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [clientError, setClientError] = useState<ApiClientError | null>(null);
  const [costCenters, setCostCenters] = useState<CentroCostePublic[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getBillingConfig(controller.signal), listCategories({}, controller.signal), listConcepts({ pageSize: 100 }, controller.signal)])
      .then(([cfg, cats, conceptPage]) => {
        setConfig(cfg);
        setCategories(cats);
        setConcepts(conceptPage.items);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setCatalogError(toClientError(error));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (clienteId === '') {
      setClient(null);
      setCostCenters([]);
      setClientError(null);
      return undefined;
    }
    const controller = new AbortController();
    setClientLoading(true);
    setClientError(null);
    Promise.all([getClient(clienteId, controller.signal), listCostCenters(clienteId, controller.signal)])
      .then(([detail, centers]) => {
        setClient(detail);
        setCostCenters(centers);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setClient(null);
        setCostCenters([]);
        setClientError(toClientError(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setClientLoading(false);
      });
    return () => controller.abort();
  }, [clienteId]);

  return { config, categories, concepts, catalogError, client, clientLoading, clientError, costCenters };
}

/** Suma de días naturales a una fecha `YYYY-MM-DD` (UTC, sin efectos de horario de verano). */
export function addDaysIso(date: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const d = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
