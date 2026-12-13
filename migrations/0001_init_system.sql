-- Migración inicial: metadatos técnicos del sistema para verificación de D1 y control de entorno sintético
CREATE TABLE IF NOT EXISTS system_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
