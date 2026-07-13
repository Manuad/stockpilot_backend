CREATE TABLE delivery_addresses (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  external_client_id UUID        NOT NULL REFERENCES external_clients(id) ON DELETE CASCADE,
  tenant_id          UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label              TEXT        NOT NULL,
  address_line_1     TEXT        NOT NULL,
  address_line_2     TEXT,
  city               TEXT        NOT NULL,
  state              TEXT        NOT NULL,
  postal_code        TEXT        NOT NULL,
  country            TEXT        NOT NULL DEFAULT 'México',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_delivery_addresses_client ON delivery_addresses(external_client_id);
CREATE INDEX idx_delivery_addresses_tenant ON delivery_addresses(tenant_id);

ALTER TABLE kanban_cards
  ADD COLUMN delivery_address_id UUID REFERENCES delivery_addresses(id) ON DELETE SET NULL,
  ADD COLUMN logistics_type      TEXT NOT NULL DEFAULT 'client' CHECK (logistics_type IN ('client', 'tenant')),
  ADD COLUMN shipping_cost       NUMERIC(12, 2);
