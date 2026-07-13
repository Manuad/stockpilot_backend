-- Consumo bimestral acumulado en clientes externos
ALTER TABLE external_clients
  ADD COLUMN IF NOT EXISTS bimonthly_consumption NUMERIC NOT NULL DEFAULT 0 CHECK (bimonthly_consumption >= 0);

-- Sugerencias de ascenso de nivel
CREATE TABLE tier_suggestions (
  id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID        NOT NULL REFERENCES tenants(id),
  client_id               UUID        NOT NULL REFERENCES external_clients(id) ON DELETE CASCADE,
  current_tier_id         UUID        REFERENCES customer_tiers(id) ON DELETE SET NULL,
  suggested_tier_id       UUID        NOT NULL REFERENCES customer_tiers(id) ON DELETE CASCADE,
  accumulated_consumption NUMERIC     NOT NULL,
  status                  TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at             TIMESTAMPTZ
);

CREATE INDEX idx_tier_suggestions_tenant_client_status
  ON tier_suggestions (tenant_id, client_id, status);
