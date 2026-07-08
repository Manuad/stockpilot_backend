-- Story 8.7: Añadir ON DELETE CASCADE en campaign_recipients.campaign_id
-- Permite eliminar campañas (borrador) aunque tengan recipients asociados

ALTER TABLE campaign_recipients
  DROP CONSTRAINT IF EXISTS campaign_recipients_campaign_id_fkey,
  ADD CONSTRAINT campaign_recipients_campaign_id_fkey
    FOREIGN KEY (campaign_id)
    REFERENCES campaigns(id)
    ON DELETE CASCADE;
