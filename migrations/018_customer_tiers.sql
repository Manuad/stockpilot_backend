-- Tabla de niveles de cliente (tiers) por tenant
CREATE TABLE customer_tiers (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                   UUID        NOT NULL REFERENCES tenants(id),
  name                        TEXT        NOT NULL,
  min_bimonthly_consumption   NUMERIC     NOT NULL DEFAULT 0 CHECK (min_bimonthly_consumption >= 0),
  fixed_discount_percentage   NUMERIC     NOT NULL DEFAULT 0 CHECK (fixed_discount_percentage >= 0 AND fixed_discount_percentage <= 100),
  logistics_enabled           BOOLEAN     NOT NULL DEFAULT false,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_customer_tiers_tenant_id ON customer_tiers(tenant_id);

-- Columna de precio de lista en artículos de inventario
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS price NUMERIC NOT NULL DEFAULT 0 CHECK (price >= 0);

-- Referencia de tier en clientes externos
ALTER TABLE external_clients ADD COLUMN IF NOT EXISTS customer_tier_id UUID REFERENCES customer_tiers(id) ON DELETE SET NULL;
