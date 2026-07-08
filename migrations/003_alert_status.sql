ALTER TABLE inventory_items
  ADD COLUMN alert_status TEXT CHECK (alert_status IN ('warning', 'critical')) DEFAULT NULL;
