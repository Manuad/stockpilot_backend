export type AlertStatus = 'warning' | 'critical' | null;

export interface InventoryItem {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  unit: string;
  description?: string;
  price: number;
  cost: number;
  quantity: number;
  committedQuantity: number;
  warningThreshold: number;
  criticalThreshold: number;
  safeThreshold: number;
  isActive: boolean;
  alertStatus: AlertStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInventoryItemDto {
  sku: string;
  name: string;
  description?: string;
  price?: number;
  cost?: number;
  quantity?: number;
  warningThreshold: number;
  criticalThreshold: number;
  safeThreshold: number;
}

export interface UpdateInventoryItemDto {
  name?: string;
  description?: string;
  price?: number;
  cost?: number;
  warningThreshold?: number;
  criticalThreshold?: number;
  safeThreshold?: number;
  isActive?: boolean;
}

export type InventoryListParams = {
  page?: number;
  limit?: number;
  q?: string;
};
