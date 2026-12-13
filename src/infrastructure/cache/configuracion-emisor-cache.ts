import type { ParametrosGlobales } from '../../shared/schemas/governance';

/**
 * Registro completo de `ConfiguracionEmisor` cacheado en memoria del isolate V8.
 */
export interface EmitterConfigRecord {
  id: string;
  nombreEmpresa: string;
  identificacionFiscal: string;
  direccionFiscal: string;
  codigoPostal: string | null;
  ciudad: string;
  pais: string;
  divisaBase: string;
  emailContacto: string;
  telefonoContacto: string | null;
  plazoPagoDefectoDias: number;
  umbralAprobacionImporteCents: number;
  umbralAprobacionDescuentoBps: number;
  umbralAutoaprobacionCents: number;
  parametrosGlobales: ParametrosGlobales;
  version: number;
  updatedAt: string;
}

export interface EmitterConfigCacheStats {
  hits: number;
  misses: number;
  cached: boolean;
}

/**
 * Patrón **Singleton acotado al isolate** (`ConfiguracionEmisorCache`) — `docs/ARCHITECTURE.md §5.1`, `SLICE-12`.
 * Mantiene una única instancia en memoria por isolate del Cloudflare Worker con TTL de seguridad (60 s)
 * e invalidación explícita inmediata tras cada actualización de `ConfiguracionEmisor`.
 */
export class ConfiguracionEmisorCache {
  private static instance: ConfiguracionEmisorCache | null = null;
  private cached: { value: EmitterConfigRecord; loadedAtMs: number } | null = null;
  private hits = 0;
  private misses = 0;

  private constructor(private readonly ttlMs = 60_000) {}

  static getInstance(): ConfiguracionEmisorCache {
    if (ConfiguracionEmisorCache.instance === null) {
      ConfiguracionEmisorCache.instance = new ConfiguracionEmisorCache();
    }
    return ConfiguracionEmisorCache.instance;
  }

  /** Solo para aislamiento entre tests unitarios/integración. */
  static resetInstanceForTests(): void {
    ConfiguracionEmisorCache.instance = null;
  }

  async get(
    loader: () => Promise<EmitterConfigRecord | null>,
    nowMs = Date.now(),
  ): Promise<EmitterConfigRecord | null> {
    if (this.cached !== null && nowMs - this.cached.loadedAtMs < this.ttlMs) {
      this.hits += 1;
      return this.cached.value;
    }

    this.misses += 1;
    const loaded = await loader();
    if (loaded === null) {
      this.cached = null;
      return null;
    }
    this.cached = { value: loaded, loadedAtMs: nowMs };
    return loaded;
  }

  invalidate(): void {
    this.cached = null;
  }

  getStats(): EmitterConfigCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      cached: this.cached !== null,
    };
  }
}
