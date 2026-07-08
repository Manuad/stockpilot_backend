export type KanbanStatus = 'backlog' | 'new' | 'todo' | 'done' | 'canceled';
export type KanbanOrigin = 'api' | 'manual';
export type KanbanType = 'order' | 'quote';

export interface KanbanCardItem {
  name: string;
  quantity: number;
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
}
