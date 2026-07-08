CREATE TABLE inventory_items (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id),
  sku              TEXT        NOT NULL,
  name             TEXT        NOT NULL,
  description      TEXT,
  quantity         INT         NOT NULL DEFAULT 0,
  warning_threshold  INT       NOT NULL,
  critical_threshold INT       NOT NULL,
  safe_threshold   INT         NOT NULL,
  is_active        BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_inventory_items_tenant_sku ON inventory_items(tenant_id, sku);
CREATE INDEX idx_inventory_items_tenant ON inventory_items(tenant_id);
