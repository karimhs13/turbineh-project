import type { ApiClientRecord } from '../application/governance/ports';
import type { AuthContext } from '../application/security/types';

/** Tipado del contexto Hono: bindings del Worker (wrangler types) y variables por petición. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    /** Rellenado por el middleware `authSession` en rutas protegidas. */
    auth?: AuthContext;
    /** Rellenado por el middleware `externalApiAuth` en rutas `/api/v1/external/*`. */
    apiClient?: ApiClientRecord;
  };
};
