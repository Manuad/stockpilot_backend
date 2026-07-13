-- Umbral de proximidad de nivel para alertas del dashboard
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS tier_proximity_threshold NUMERIC NOT NULL DEFAULT 5000 CHECK (tier_proximity_threshold > 0);
