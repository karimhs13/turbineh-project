-- Migración 0003: refuerzo de la inmutabilidad de RegistroAuditoria (RB-28).
--
-- En SQLite, `INSERT OR REPLACE` resuelve el conflicto de clave borrando la fila existente
-- SIN disparar los triggers `BEFORE DELETE` (salvo con `PRAGMA recursive_triggers`), por lo que
-- `trg_registros_auditoria_no_delete` (0002) no impide sobrescribir un registro por su `id`.
--
-- Este trigger descarta (`RAISE(IGNORE)`) cualquier inserción cuyo `id` ya exista:
--   * `INSERT OR REPLACE` deja intacto el registro original (no hay borrado implícito).
--   * El `INSERT OR IGNORE` del seed sigue siendo re-ejecutable sin error.
CREATE TRIGGER IF NOT EXISTS trg_registros_auditoria_no_replace
BEFORE INSERT ON registros_auditoria
WHEN EXISTS (SELECT 1 FROM registros_auditoria WHERE id = NEW.id)
BEGIN
  SELECT RAISE(IGNORE);
END;
