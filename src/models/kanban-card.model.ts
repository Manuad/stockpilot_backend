export type KanbanStatus = 'backlog' | 'new' | 'todo' | 'awaiting_restock' | 'done' | 'canceled';
export type KanbanOrigin = 'api' | 'manual';
export type KanbanType = 'order' | 'quote';
export type LogisticsType = 'client' | 'tenant';

export interface KanbanCardItem {
  itemId?:                  string;
  name:                    string;
  sku?:                    string;
  unit?:                   string;
  quantity:                number;
  unitPrice?:              number;
  unitPriceAfterDiscount?: number;
  appliedCost?:            number | null;
  appliedMarkup?:          number | null;
  [key: string]: unknown;
}

export interface KanbanCard {
  id: string;
  tenantId: string;
  externalClientId: string | null;
  assignedUserId: string | null;
  status: KanbanStatus;
  origin: KanbanOrigin;
  type: KanbanType;
  isBlocked: boolean;
  items: KanbanCardItem[];
  orderNumber: string;
  stockDecremented: boolean;
  deliveryAddressId: string | null;
  logisticsType: LogisticsType;
  shippingCost: number | null;
  statusChangedAt: Date;
  lastTimeAlertSentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface KanbanCardCompact {
  id: string;
  orderNumber: string;
  status: KanbanStatus;
  origin: KanbanOrigin;
  type: KanbanType;
  isBlocked: boolean;
  items: KanbanCardItem[];
  externalClientName: string | null;
  assignedUserEmail: string | null;
  statusChangedAt: Date;
  createdAt: Date;
}

export interface KanbanCardHistoryEntry {
  createdAt: Date;
  action: string;
  payload: Record<string, unknown>;
  actorEmail: string | null;
}

export interface KanbanCardDetail extends KanbanCard {
  externalClientName: string | null;
  externalClientEmail: string | null;
  assignedUserEmail: string | null;
  history: KanbanCardHistoryEntry[];
}

export interface CreateKanbanCardDto {
  externalClientId?: string | null;
  assignedUserId?: string | null;
  status?: KanbanStatus;
  origin?: KanbanOrigin;
  type?: KanbanType;
  isBlocked?: boolean;
  items: KanbanCardItem[];
  orderNumber: string;
  deliveryAddressId?: string | null;
  logisticsType?: LogisticsType;
  shippingCost?: number | null;
}
