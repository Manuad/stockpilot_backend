import type { DbClient } from './base.repository.js';
import type { TopClient, DeadStockItem, StockAlert, BacklogStaleCard, InactiveTokenClient, AssignedCard, CampaignSignal, TierProximityItem } from '../models/dashboard.model.js';

interface PeriodRow {
  cards_done: string;
  items_shipped: string;
  active_clients: string;
}

interface TopClientRow {
  id: string;
  name: string;
  cards_done: string;
}

interface DeadStockRow {
  id: string;
  sku: string;
  name: string;
  days_idle: string | null;
}

interface StockAlertRow {
  id: string;
  sku: string;
  name: string;
  quantity: string;
  warning_threshold: string;
  critical_threshold: string;
  alert_status: 'warning' | 'critical';
}

interface BacklogStaleRow {
  id: string;
  order_number: string;
  updated_at: string;
}

interface InactiveTokenClientRow {
  id: string;
  name: string;
}

interface AssignedCardRow {
  id: string;
  order_number: string;
  is_blocked: boolean;
  created_at: string;
}

export const dashboardRepository = (db: DbClient) => ({
  async getPeriodSummary(tenantId: string, start: Date, end: Date) {
    const result = await db.query<PeriodRow>(
      `SELECT
        COUNT(*)                           AS cards_done,
        COALESCE((
          SELECT SUM((item->>'confirmedQuantity')::int)
          FROM kanban_cards kc2
          CROSS JOIN LATERAL jsonb_array_elements(kc2.items) AS item
          WHERE kc2.tenant_id = $1
            AND kc2.status = 'done'
            AND kc2.updated_at >= $2
            AND kc2.updated_at < $3
        ), 0)                              AS items_shipped,
        COUNT(DISTINCT external_client_id) AS active_clients
      FROM kanban_cards
      WHERE tenant_id = $1
        AND status = 'done'
        AND updated_at >= $2
        AND updated_at < $3`,
      [tenantId, start, end],
    );
    const row = result.rows[0]!;
    return {
      cardsDone: parseInt(row.cards_done, 10),
      itemsShipped: parseInt(row.items_shipped, 10),
      activeClients: parseInt(row.active_clients, 10),
    };
  },

  async getTopClients(tenantId: string, start: Date, end: Date): Promise<TopClient[]> {
    const result = await db.query<TopClientRow>(
      `SELECT
        ec.id,
        ec.name,
        COUNT(kc.id) AS cards_done
      FROM kanban_cards kc
      JOIN external_clients ec ON ec.id = kc.external_client_id
      WHERE kc.tenant_id = $1
        AND kc.status = 'done'
        AND kc.updated_at >= $2
        AND kc.updated_at < $3
      GROUP BY ec.id, ec.name
      ORDER BY cards_done DESC
      LIMIT 5`,
      [tenantId, start, end],
    );
    return result.rows.map(r => ({
      id: r.id,
      name: r.name,
      cardsDone: parseInt(r.cards_done, 10),
    }));
  },

  async getDeadStock(tenantId: string): Promise<DeadStockItem[]> {
    const result = await db.query<DeadStockRow>(
      `SELECT
        ii.id,
        ii.sku,
        ii.name,
        EXTRACT(DAY FROM NOW() - last_done.updated_at)::int AS days_idle
      FROM inventory_items ii
      LEFT JOIN LATERAL (
        SELECT kc.updated_at
        FROM kanban_cards kc
        WHERE kc.tenant_id = $1
          AND kc.status = 'done'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(kc.items) AS item
            WHERE (item->>'itemId') = ii.id::text
          )
        ORDER BY kc.updated_at DESC
        LIMIT 1
      ) last_done ON true
      WHERE ii.tenant_id = $1
        AND (last_done.updated_at IS NULL OR last_done.updated_at < NOW() - INTERVAL '30 days')
      ORDER BY last_done.updated_at ASC NULLS FIRST`,
      [tenantId],
    );
    return result.rows.map(r => ({
      id: r.id,
      sku: r.sku,
      name: r.name,
      daysIdle: r.days_idle !== null ? parseInt(String(r.days_idle), 10) : null,
    }));
  },

  async getStockAlerts(tenantId: string): Promise<StockAlert[]> {
    const result = await db.query<StockAlertRow>(
      `SELECT id, sku, name, quantity, warning_threshold, critical_threshold, alert_status
      FROM inventory_items
      WHERE tenant_id = $1
        AND alert_status IS NOT NULL
      ORDER BY CASE alert_status WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 END, name`,
      [tenantId],
    );
    return result.rows.map(r => ({
      id: r.id,
      sku: r.sku,
      name: r.name,
      quantity: parseInt(String(r.quantity), 10),
      warningThreshold: parseInt(String(r.warning_threshold), 10),
      criticalThreshold: parseInt(String(r.critical_threshold), 10),
      alertStatus: r.alert_status,
    }));
  },

  async getBacklogStale(tenantId: string): Promise<BacklogStaleRow[]> {
    const result = await db.query<BacklogStaleRow>(
      `SELECT id, order_number, updated_at
      FROM kanban_cards
      WHERE tenant_id = $1
        AND status = 'backlog'
        AND updated_at < NOW() - INTERVAL '24 hours'
      ORDER BY updated_at ASC
      LIMIT 50`,
      [tenantId],
    );
    return result.rows;
  },

  async getInactiveTokenClients(tenantId: string): Promise<InactiveTokenClient[]> {
    const result = await db.query<InactiveTokenClientRow>(
      `SELECT ec.id, ec.name
      FROM external_clients ec
      WHERE ec.tenant_id = $1
        AND ec.is_active = true
        AND EXISTS (
          SELECT 1 FROM api_tokens at
          WHERE at.external_client_id = ec.id
            AND at.tenant_id = $1
            AND at.status = 'active'
        )
        AND NOT EXISTS (
          SELECT 1 FROM kanban_cards kc
          WHERE kc.external_client_id = ec.id
            AND kc.tenant_id = $1
            AND kc.created_at >= NOW() - INTERVAL '90 days'
        )
      ORDER BY ec.name ASC`,
      [tenantId],
    );
    return result.rows.map(r => ({ id: r.id, name: r.name }));
  },

  async getAssignedCards(tenantId: string, actorId: string): Promise<AssignedCard[]> {
    const result = await db.query<AssignedCardRow>(
      `SELECT id, order_number, is_blocked, created_at
      FROM kanban_cards
      WHERE tenant_id = $1
        AND status = 'todo'
        AND assigned_user_id = $2
      ORDER BY created_at ASC`,
      [tenantId, actorId],
    );
    return result.rows.map(r => ({
      id: r.id,
      orderNumber: r.order_number,
      isBlocked: r.is_blocked,
      createdAt: r.created_at,
    }));
  },

  async getTierProximity(tenantId: string): Promise<TierProximityItem[]> {
    interface TierProximityRow {
      client_id: string;
      client_name: string;
      current_tier_name: string | null;
      next_tier_name: string;
      amount_remaining: string;
    }
    const result = await db.query<TierProximityRow>(
      `SELECT
        ec.id                                  AS client_id,
        ec.name                                AS client_name,
        ct.name                                AS current_tier_name,
        next_tier.name                         AS next_tier_name,
        (next_tier.min_bimonthly_consumption
          - ec.bimonthly_consumption)::numeric AS amount_remaining
      FROM external_clients ec
      CROSS JOIN LATERAL (
        SELECT id, name, min_bimonthly_consumption
        FROM customer_tiers
        WHERE tenant_id = $1
          AND min_bimonthly_consumption > ec.bimonthly_consumption
        ORDER BY min_bimonthly_consumption ASC
        LIMIT 1
      ) next_tier
      LEFT JOIN customer_tiers ct ON ct.id = ec.customer_tier_id
      JOIN tenants t ON t.id = $1
      WHERE ec.tenant_id = $1
        AND ec.is_active = true
        AND ec.bimonthly_consumption > 0
        AND (next_tier.min_bimonthly_consumption - ec.bimonthly_consumption) <= t.tier_proximity_threshold
      ORDER BY amount_remaining ASC`,
      [tenantId],
    );
    return result.rows.map(r => ({
      clientId: r.client_id,
      clientName: r.client_name,
      currentTierName: r.current_tier_name ?? null,
      nextTierName: r.next_tier_name,
      amountRemaining: parseFloat(r.amount_remaining),
    }));
  },

  async getCampaignSignals(tenantId: string): Promise<CampaignSignal[]> {
    const result = await db.query<{ zone: string; client_count: string }>(
      `SELECT
        COALESCE(NULLIF(TRIM(ec.fiscal_address), ''), 'Sin localidad') AS zone,
        COUNT(ec.id)::text AS client_count
      FROM external_clients ec
      WHERE ec.tenant_id = $1
        AND ec.is_active = true
        AND NOT EXISTS (
          SELECT 1 FROM kanban_cards kc
          WHERE kc.external_client_id = ec.id
            AND kc.tenant_id = $1
            AND kc.status = 'done'
            AND kc.updated_at >= NOW() - INTERVAL '30 days'
        )
      GROUP BY zone
      HAVING COUNT(ec.id) > 0
      ORDER BY client_count DESC`,
      [tenantId],
    );
    return result.rows.map(r => ({
      zone: r.zone,
      clientCount: parseInt(r.client_count, 10),
    }));
  },
});
