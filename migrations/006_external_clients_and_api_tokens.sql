CREATE TYPE payment_mode AS ENUM ('prepaid', 'credit');
CREATE TYPE token_status AS ENUM ('active', 'paused', 'revoked');

CREATE TABLE external_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  rfc TEXT NOT NULL,
  cfdi_use TEXT NOT NULL DEFAULT '',
  fiscal_regime TEXT NOT NULL DEFAULT '',
  fiscal_address TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone_1 TEXT NOT NULL DEFAULT '',
  phone_2 TEXT NOT NULL DEFAULT '',
  payment_mode payment_mode NOT NULL DEFAULT 'prepaid',
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  external_client_id UUID NOT NULL REFERENCES external_clients(id),
  token_hash TEXT NOT NULL,
  status token_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX idx_external_clients_tenant_id ON external_clients(tenant_id, id);
CREATE INDEX idx_external_clients_tenant_rfc ON external_clients(tenant_id, rfc);
CREATE INDEX idx_api_tokens_tenant ON api_tokens(tenant_id, external_client_id);
