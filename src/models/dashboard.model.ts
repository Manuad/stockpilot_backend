export interface DashboardPeriod {
  cardsDone: number;
  itemsShipped: number;
  activeClients: number;
}

export interface TopClient {
  id: string;
  name: string;
  cardsDone: number;
}

export interface DeadStockItem {
  id: string;
  sku: string;
  name: string;
  daysIdle: number | null;
}

export interface StockAlert {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  warningThreshold: number;
  criticalThreshold: number;
  alertStatus: 'warning' | 'critical';
}

export interface DashboardDeltas {
  cardsDone: number;
  itemsShipped: number;
  activeClients: number;
}

export interface DashboardSummary {
  currentPeriod: DashboardPeriod;
  previousPeriod: DashboardPeriod;
  deltas: DashboardDeltas;
  topClients: TopClient[];
  deadStock: DeadStockItem[];
  stockAlerts: StockAlert[];
}

export interface BacklogStaleCard {
  id: string;
  orderNumber: string;
  updatedAt: string;
  hoursStale: number;
}

export interface InactiveTokenClient {
  id: string;
  name: string;
}

export interface AdminWidgets {
  stockAlerts: StockAlert[];
  backlogStale: BacklogStaleCard[];
  inactiveTokenClients: InactiveTokenClient[];
}

export interface AssignedCard {
  id: string;
  orderNumber: string;
  isBlocked: boolean;
  createdAt: string;
}

export interface OperativoWidgets {
  assignedCards: AssignedCard[];
  criticalAlerts: StockAlert[];
}

export interface CampaignSignal {
  zone: string;
  clientCount: number;
}

export interface TierProximityItem {
  clientId: string;
  clientName: string;
  currentTierName: string | null;
  nextTierName: string;
  amountRemaining: number;
}
