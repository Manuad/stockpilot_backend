-- Políticas de columna Kanban: WIP limit y tiempo máximo
CREATE TABLE kanban_column_policies (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id),
  column_name    TEXT NOT NULL CHECK (column_name IN ('backlog','new','todo','awaiting_restock','done')),
  wip_limit      INT CHECK (wip_limit >= 1),
  max_time_hours INT CHECK (max_time_hours >= 1),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, column_name)
);

-- Timestamp de cuando la tarjeta entró al estado actual (base del semáforo de tiempo)
ALTER TABLE kanban_cards
  ADD COLUMN status_changed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN last_time_alert_sent_at TIMESTAMPTZ;

-- Para tarjetas existentes, status_changed_at = created_at
UPDATE kanban_cards SET status_changed_at = created_at;
