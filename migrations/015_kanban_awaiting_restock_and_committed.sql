-- Agrega columna committed_quantity a inventory_items
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS committed_quantity INT NOT NULL DEFAULT 0;

-- Amplía el CHECK constraint de kanban_cards.status para incluir awaiting_restock
ALTER TABLE kanban_cards DROP CONSTRAINT IF EXISTS kanban_cards_status_check;
ALTER TABLE kanban_cards ADD CONSTRAINT kanban_cards_status_check
  CHECK (status IN ('backlog','new','todo','awaiting_restock','done','canceled'));
