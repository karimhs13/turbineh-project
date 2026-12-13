/**
 * Adaptador de configuración para `@cloudflare/vite-plugin` v2.
 *
 * Desde la v2, el plugin de Vite ya no lee `wrangler.jsonc` y exige `cloudflare.config.ts`.
 * Para no duplicar la configuración, este archivo NO define valores propios: los deriva de
 * `wrangler.jsonc`, que sigue siendo la única fuente de verdad (también para `wrangler types`
 * y `wrangler d1 migrations apply`). Cualquier cambio de bindings se hace en `wrangler.jsonc`.
 */
import { bindings, triggers, type CloudflareConfig, type D1Binding, type R2Binding } from 'cf/config';
import { experimental_readRawConfig } from 'wrangler';

const { rawConfig } = experimental_readRawConfig({ config: 'wrangler.jsonc' });

function required<T>(value: T | undefined, field: string): T {
  if (value === undefined) {
    throw new Error(`wrangler.jsonc: falta el campo obligatorio "${field}".`);
  }
  return value;
}

const env: Record<string, D1Binding | R2Binding> = {};

for (const db of rawConfig.d1_databases ?? []) {
  env[db.binding] = bindings.d1({
    ...(db.database_id === undefined ? {} : { id: db.database_id }),
    ...(db.database_name === undefined ? {} : { name: db.database_name }),
  });
}

for (const bucket of rawConfig.r2_buckets ?? []) {
  env[bucket.binding] = bindings.r2({
    ...(bucket.bucket_name === undefined ? {} : { name: bucket.bucket_name }),
  });
}

const assets = rawConfig.assets;
const observability = rawConfig.observability;

export default {
  worker: {
    name: required(rawConfig.name, 'name'),
    compatibilityDate: required(rawConfig.compatibility_date, 'compatibility_date'),
    ...(rawConfig.compatibility_flags === undefined ? {} : { compatibilityFlags: rawConfig.compatibility_flags }),
    entrypoint: required(rawConfig.main, 'main'),
    ...(assets === undefined
      ? {}
      : {
          assets: {
            ...(assets.not_found_handling === undefined ? {} : { notFoundHandling: assets.not_found_handling }),
            ...(assets.html_handling === undefined ? {} : { htmlHandling: assets.html_handling }),
            ...(assets.run_worker_first === undefined ? {} : { runWorkerFirst: assets.run_worker_first }),
          },
        }),
    env,
    triggers: (rawConfig.triggers?.crons ?? []).map((schedule) => triggers.scheduled({ schedule })),
    ...(observability === undefined
      ? {}
      : {
          observability: {
            ...(observability.enabled === undefined ? {} : { enabled: observability.enabled }),
            ...(observability.traces === undefined
              ? {}
              : { traces: { ...(observability.traces.enabled === undefined ? {} : { enabled: observability.traces.enabled }) } }),
          },
        }),
  },
} satisfies CloudflareConfig;
