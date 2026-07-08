-- Story 8.2: Selección de Destinatarios con Filtros de Zona, Consumo y Adeudos
-- Añade campos de segmentación para el módulo de campañas

ALTER TABLE external_clients
  ADD COLUMN IF NOT EXISTS locality TEXT,
  ADD COLUMN IF NOT EXISTS debt NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_external_clients_locality ON external_clients(tenant_id, locality);
