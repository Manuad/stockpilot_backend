CREATE TABLE kanban_cards (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID        NOT NULL REFERENCES tenants(id),
  external_client_id UUID,
  assigned_user_id   UUID        REFERENCES users(id),
  status             TEXT        NOT NULL DEFAULT 'backlog' CHECK (status IN ('backlog','new','todo','done','canceled')),
  origin             TEXT        NOT NULL DEFAULT 'manual' CHECK (origin IN ('api','manual')),
  type               TEXT        NOT NULL DEFAULT 'order' CHECK (type IN ('order','quote')),
  is_blocked         BOOLEAN     NOT NULL DEFAULT false,
  items              JSONB       NOT NULL DEFAULT '[]',
  order_number       TEXT        NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_kanban_cards_tenant_order_number ON kanban_cards(tenant_id, order_number);
CREATE INDEX idx_kanban_cards_tenant_status ON kanban_cards(tenant_id, status);
CREATE INDEX idx_kanban_cards_tenant_created_at ON kanban_cards(tenant_id, created_at);
