-- Story 8.4: Tabla de destinatarios de campaña (snapshot al momento del envío)

CREATE TABLE campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id),
  external_client_id UUID NOT NULL REFERENCES external_clients(id),
  email TEXT NOT NULL,
  sent_at TIMESTAMPTZ,
  tenant_id UUID NOT NULL REFERENCES tenants(id)
);

CREATE INDEX idx_campaign_recipients_campaign ON campaign_recipients(campaign_id);
