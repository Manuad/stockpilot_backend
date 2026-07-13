-- Agrega constraint CHECK (committed_quantity >= 0) a inventory_items
-- Garantiza que committed_quantity nunca sea negativo a nivel de base de datos
ALTER TABLE inventory_items
  ADD CONSTRAINT inventory_items_committed_quantity_non_negative
  CHECK (committed_quantity >= 0);
