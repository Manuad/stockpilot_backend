-- Migration 013: Lead Management Table

CREATE TYPE lead_status AS ENUM ('COLD_PROSPECT', 'CONTACTED', 'INVALID', 'CLIENT');

CREATE TABLE leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  rating FLOAT,
  reviews_count INT,
  priority INT NOT NULL DEFAULT 3,
  status lead_status NOT NULL DEFAULT 'COLD_PROSPECT',
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_leads_tenant_phone ON leads(tenant_id, phone);
CREATE INDEX idx_leads_tenant ON leads(tenant_id);
