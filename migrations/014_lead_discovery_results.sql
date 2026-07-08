CREATE TYPE lead_discovery_status AS ENUM ('pending', 'running', 'completed', 'failed');

CREATE TABLE lead_discovery_results (
  id             UUID                  PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID                  NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id        UUID                  NOT NULL UNIQUE,
  keyword        TEXT                  NOT NULL,
  location       TEXT                  NOT NULL,
  status         lead_discovery_status NOT NULL DEFAULT 'pending',
  results        JSONB,
  result_count   INT                   NOT NULL DEFAULT 0,
  error_message  TEXT,
  created_at     TIMESTAMPTZ           NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ           NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_lead_discovery_tenant_task ON lead_discovery_results (tenant_id, task_id);
