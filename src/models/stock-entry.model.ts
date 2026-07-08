export interface CreateStockEntryDto {
  items: Array<{ itemId: string; quantity: number }>;
}

export interface StockEntryResultItem {
  itemId: string;
  sku: string;
  name: string;
  previousQty: number;
  delta: number;
  newQty: number;
}

export interface StockEntryResult {
  entryId: string;
  items: StockEntryResultItem[];
}
