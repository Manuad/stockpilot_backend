import { db } from '../config/index.js';
import { dashboardRepository } from '../repositories/dashboard.repository.js';
import type { DashboardSummary, AdminWidgets, OperativoWidgets, CampaignSignal, TierProximityItem } from '../models/dashboard.model.js';

function getMonthBounds(now: Date): { currentStart: Date; currentEnd: Date; previousStart: Date; previousEnd: Date } {
  const year = now.getFullYear();
  const month = now.getMonth();

  const currentStart = new Date(Date.UTC(year, month, 1));
  const currentEnd   = new Date(Date.UTC(year, month + 1, 1));

  const previousStart = new Date(Date.UTC(year, month - 1, 1));
  const previousEnd   = currentStart;

  return { currentStart, currentEnd, previousStart, previousEnd };
}

function calcDelta(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export const dashboardService = {
  async getSummary(tenantId: string): Promise<DashboardSummary> {
    const repo = dashboardRepository(db);
    const { currentStart, currentEnd, previousStart, previousEnd } = getMonthBounds(new Date());

    const [currentPeriod, previousPeriod, topClients, deadStock, stockAlerts] = await Promise.all([
      repo.getPeriodSummary(tenantId, currentStart, currentEnd),
      repo.getPeriodSummary(tenantId, previousStart, previousEnd),
      repo.getTopClients(tenantId, currentStart, currentEnd),
      repo.getDeadStock(tenantId),
      repo.getStockAlerts(tenantId),
    ]);

    const deltas = {
      cardsDone: calcDelta(currentPeriod.cardsDone, previousPeriod.cardsDone),
      itemsShipped: calcDelta(currentPeriod.itemsShipped, previousPeriod.itemsShipped),
      activeClients: calcDelta(currentPeriod.activeClients, previousPeriod.activeClients),
    };

    return {
      currentPeriod,
      previousPeriod,
      deltas,
      topClients,
      deadStock,
      stockAlerts,
    };
  },

  async getAdminWidgets(tenantId: string): Promise<AdminWidgets> {
    const repo = dashboardRepository(db);

    const [stockAlerts, backlogRows, inactiveTokenClients] = await Promise.all([
      repo.getStockAlerts(tenantId),
      repo.getBacklogStale(tenantId),
      repo.getInactiveTokenClients(tenantId),
    ]);

    const backlogStale = backlogRows.map(r => ({
      id: r.id,
      orderNumber: r.order_number,
      updatedAt: r.updated_at,
      hoursStale: Math.floor((Date.now() - new Date(r.updated_at).getTime()) / 3_600_000),
    }));

    return { stockAlerts, backlogStale, inactiveTokenClients };
  },

  async getOperativoWidgets(tenantId: string, actorId: string): Promise<OperativoWidgets> {
    const repo = dashboardRepository(db);

    const [assignedCards, allAlerts] = await Promise.all([
      repo.getAssignedCards(tenantId, actorId),
      repo.getStockAlerts(tenantId),
    ]);

    const criticalAlerts = allAlerts.filter(a => a.alertStatus === 'critical');

    return { assignedCards, criticalAlerts };
  },

  async getCampaignSignals(tenantId: string): Promise<CampaignSignal[]> {
    return dashboardRepository(db).getCampaignSignals(tenantId);
  },

  async getTierProximity(tenantId: string): Promise<TierProximityItem[]> {
    return dashboardRepository(db).getTierProximity(tenantId);
  },
};
