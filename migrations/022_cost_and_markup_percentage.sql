-- Costo de fábrica en artículos de inventario (Story 4.10)
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS cost NUMERIC NOT NULL DEFAULT 0 CHECK (cost >= 0);

-- Margen comercial en niveles de cliente (Story 4.10)
ALTER TABLE customer_tiers
  ADD COLUMN IF NOT EXISTS markup_percentage NUMERIC NOT NULL DEFAULT 0
    CHECK (markup_percentage >= 0 AND markup_percentage <= 1000);

