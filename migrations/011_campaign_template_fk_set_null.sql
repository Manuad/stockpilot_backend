-- Story 8.6: Corrección de FK campaigns.template_id → ON DELETE SET NULL
ALTER TABLE campaigns
  DROP CONSTRAINT IF EXISTS campaigns_template_id_fkey,
  ADD CONSTRAINT campaigns_template_id_fkey
    FOREIGN KEY (template_id)
    REFERENCES campaign_templates(id)
    ON DELETE SET NULL;
