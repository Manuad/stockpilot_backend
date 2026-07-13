import type { DbClient } from './base.repository.js';
import type { KanbanCard, KanbanCardCompact, KanbanCardDetail, CreateKanbanCardDto } from '../models/kanban-card.model.js';

const mapRow = (row: Record<string, unknown>): KanbanCard => ({
  id: row['id'] as string,
  tenantId: row['tenant_id'] as string,
  externalClientId: (row['external_client_id'] as string | null) ?? null,
  assignedUserId: (row['assigned_user_id'] as string | null) ?? null,
  status: row['status'] as KanbanCard['status'],
  origin: row['origin'] as KanbanCard['origin'],
  type: row['type'] as KanbanCard['type'],
  isBlocked: row['is_blocked'] as boolean,
  items: (row['items'] as KanbanCard['items']) ?? [],
  orderNumber: row['order_number'] as string,
  stockDecremented: (row['stock_decremented'] as boolean) ?? false,
  deliveryAddressId: (row['delivery_address_id'] as string | null) ?? null,
  logisticsType: ((row['logistics_type'] as string | null) ?? 'client') as KanbanCard['logisticsType'],
  shippingCost: row['shipping_cost'] != null ? parseFloat(row['shipping_cost'] as string) : null,
  statusChangedAt: (row['status_changed_at'] as Date) ?? new Date(),
  lastTimeAlertSentAt: (row['last_time_alert_sent_at'] as Date | null) ?? null,
  createdAt: row['created_at'] as Date,
  updatedAt: row['updated_at'] as Date,
});

const mapCompactRow = (row: Record<string, unknown>): KanbanCardCompact => ({
  id: row['id'] as string,
  orderNumber: row['order_number'] as string,
  status: row['status'] as KanbanCard['status'],
  origin: row['origin'] as KanbanCard['origin'],
  type: row['type'] as KanbanCard['type'],
  isBlocked: row['is_blocked'] as boolean,
  items: (row['items'] as KanbanCard['items']) ?? [],
  externalClientName: (row['external_client_name'] as string | null) ?? null,
  assignedUserEmail: (row['assigned_user_email'] as string | null) ?? null,
  statusChangedAt: (row['status_changed_at'] as Date) ?? new Date(),
  createdAt: row['created_at'] as Date,
});

// Cached result of whether external_clients table exists (checked once per process)
let externalClientsTableExists: boolean | null = null;

async function checkExternalClientsTable(db: DbClient): Promise<boolean> {
  if (externalClientsTableExists !== null) return externalClientsTableExists;
  const res = await db.query<Record<string, unknown>>(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'external_clients'`,
    [],
  );
  externalClientsTableExists = (res.rows.length > 0);
  return externalClientsTableExists;
}

function buildCompactSelect(hasExternalClients: boolean): string {
  const ecJoin = hasExternalClients
    ? 'LEFT JOIN external_clients ec ON ec.id = kc.external_client_id'
    : '';
  const ecField = hasExternalClients ? 'ec.name AS external_client_name' : 'NULL AS external_client_name';
  return `SELECT kc.id, kc.order_number, kc.status, kc.origin, kc.type, kc.is_blocked,
              kc.items, kc.created_at, kc.status_changed_at,
              u.email AS assigned_user_email,
              ${ecField}
       FROM kanban_cards kc
       LEFT JOIN users u ON u.id = kc.assigned_user_id AND u.tenant_id = kc.tenant_id
       ${ecJoin}`;
}

export const kanbanCardRepository = (db: DbClient) => ({
  async listByTenantAndStatus(tenantId: string, statuses: string[], assignedUserId?: string): Promise<KanbanCardCompact[]> {
    const hasEc = await checkExternalClientsTable(db);
    const params: unknown[] = [tenantId, ...statuses];
    const placeholders = statuses.map((_, i) => `$${i + 2}`).join(',');
    let query = `${buildCompactSelect(hasEc)}
       WHERE kc.tenant_id = $1
         AND kc.status IN (${placeholders})`;
    if (assignedUserId) {
      query += ` AND kc.assigned_user_id = $${params.length + 1}`;
      params.push(assignedUserId);
    }
    query += ' ORDER BY kc.created_at ASC';
    const result = await db.query<Record<string, unknown>>(query, params);
    return result.rows.map(mapCompactRow);
  },

  async listAllByTenant(tenantId: string, assignedUserId?: string): Promise<KanbanCardCompact[]> {
    const hasEc = await checkExternalClientsTable(db);
    const params: unknown[] = [tenantId];
    let query = `${buildCompactSelect(hasEc)}
       WHERE kc.tenant_id = $1`;
    if (assignedUserId) {
      query += ` AND kc.assigned_user_id = $${params.length + 1}`;
      params.push(assignedUserId);
    }
    query += ' ORDER BY kc.created_at ASC';
    const result = await db.query<Record<string, unknown>>(query, params);
    return result.rows.map(mapCompactRow);
  },

  async getById(tenantId: string, cardId: string): Promise<KanbanCard | null> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
              is_blocked, items, order_number, stock_decremented,
              delivery_address_id, logistics_type, shipping_cost,
              status_changed_at, last_time_alert_sent_at, created_at, updated_at
       FROM kanban_cards
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, cardId],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async getDetailById(tenantId: string, cardId: string): Promise<Omit<KanbanCardDetail, 'history'> | null> {
    const hasEc = await checkExternalClientsTable(db);
    const ecJoin = hasEc ? 'LEFT JOIN external_clients ec ON ec.id = kc.external_client_id' : '';
    const ecNameField = hasEc ? 'ec.name AS external_client_name' : 'NULL AS external_client_name';
    const ecEmailField = hasEc ? 'ec.email AS external_client_email' : 'NULL AS external_client_email';
    const result = await db.query<Record<string, unknown>>(
      `SELECT kc.id, kc.tenant_id, kc.external_client_id, kc.assigned_user_id,
              kc.status, kc.origin, kc.type, kc.is_blocked, kc.items,
              kc.order_number, kc.stock_decremented,
              kc.delivery_address_id, kc.logistics_type, kc.shipping_cost,
              kc.status_changed_at, kc.last_time_alert_sent_at,
              kc.created_at, kc.updated_at,
              u.email AS assigned_user_email,
              ${ecNameField},
              ${ecEmailField}
       FROM kanban_cards kc
       LEFT JOIN users u ON u.id = kc.assigned_user_id AND u.tenant_id = kc.tenant_id
       ${ecJoin}
       WHERE kc.tenant_id = $1 AND kc.id = $2`,
      [tenantId, cardId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const rawEmail = (row['external_client_email'] as string | null) ?? null;
    return {
      ...mapRow(row),
      externalClientName: (row['external_client_name'] as string | null) ?? null,
      externalClientEmail: rawEmail && rawEmail.trim() !== '' ? rawEmail : null,
      assignedUserEmail: (row['assigned_user_email'] as string | null) ?? null,
    };
  },

  async updateStatus(tenantId: string, cardId: string, newStatus: KanbanCard['status']): Promise<KanbanCard | null> {
    const result = await db.query<Record<string, unknown>>(
      `UPDATE kanban_cards
       SET status = $3, status_changed_at = NOW(), updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2
       RETURNING id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
                 is_blocked, items, order_number, stock_decremented,
                 delivery_address_id, logistics_type, shipping_cost,
                 status_changed_at, last_time_alert_sent_at, created_at, updated_at`,
      [tenantId, cardId, newStatus],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async markStockDecremented(tenantId: string, cardId: string): Promise<void> {
    await db.query(
      `UPDATE kanban_cards SET stock_decremented = true, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, cardId],
    );
  },

  async markStockReverted(tenantId: string, cardId: string): Promise<void> {
    await db.query(
      `UPDATE kanban_cards SET stock_decremented = false, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, cardId],
    );
  },

  async insert(tenantId: string, dto: CreateKanbanCardDto): Promise<KanbanCard> {
    const result = await db.query<Record<string, unknown>>(
      `INSERT INTO kanban_cards
         (tenant_id, external_client_id, assigned_user_id, status, origin, type, is_blocked, items, order_number,
          delivery_address_id, logistics_type, shipping_cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
                 is_blocked, items, order_number,
                 delivery_address_id, logistics_type, shipping_cost,
                 status_changed_at, last_time_alert_sent_at, created_at, updated_at`,
      [
        tenantId,
        dto.externalClientId ?? null,
        dto.assignedUserId ?? null,
        dto.status ?? 'backlog',
        dto.origin ?? 'manual',
        dto.type ?? 'order',
        dto.isBlocked ?? false,
        JSON.stringify(dto.items),
        dto.orderNumber,
        dto.deliveryAddressId ?? null,
        dto.logisticsType ?? 'client',
        dto.shippingCost ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Insert did not return a row');
    return mapRow(row);
  },

  async updateAssignment(tenantId: string, cardId: string, assignedUserId: string | null): Promise<KanbanCard | null> {
    const result = await db.query<Record<string, unknown>>(
      `UPDATE kanban_cards
       SET assigned_user_id = $3, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2
       RETURNING id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
                 is_blocked, items, order_number, stock_decremented,
                 delivery_address_id, logistics_type, shipping_cost,
                 status_changed_at, last_time_alert_sent_at, created_at, updated_at`,
      [tenantId, cardId, assignedUserId],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async findByIdAndClient(tenantId: string, id: string, externalClientId: string): Promise<KanbanCard | null> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
              is_blocked, items, order_number, stock_decremented,
              delivery_address_id, logistics_type, shipping_cost,
              status_changed_at, last_time_alert_sent_at, created_at, updated_at
       FROM kanban_cards
       WHERE tenant_id = $1 AND id = $2 AND external_client_id = $3`,
      [tenantId, id, externalClientId],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async getAllocatedPendingQuantity(tenantId: string, itemId: string): Promise<number> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT COALESCE(SUM((item->>'quantity')::int), 0) AS allocated
       FROM kanban_cards,
            jsonb_array_elements(items) AS item
       WHERE tenant_id = $1
         AND status IN ('backlog', 'new', 'todo', 'awaiting_restock')
         AND type = 'order'
         AND item->>'itemId' = $2`,
      [tenantId, itemId],
    );
    return parseInt((result.rows[0]?.['allocated'] as string) ?? '0', 10);
  },

  async updateQuoteToOrder(
    tenantId: string,
    cardId: string,
    items: KanbanCard['items'],
    isBlocked: boolean,
  ): Promise<KanbanCard | null> {
    const result = await db.query<Record<string, unknown>>(
      `UPDATE kanban_cards
       SET type = 'order', status = 'new', status_changed_at = NOW(), items = $3, is_blocked = $4, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2 AND type = 'quote' AND status = 'backlog'
       RETURNING id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
                 is_blocked, items, order_number, stock_decremented,
                 delivery_address_id, logistics_type, shipping_cost,
                 status_changed_at, last_time_alert_sent_at, created_at, updated_at`,
      [tenantId, cardId, JSON.stringify(items), isBlocked],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async getMaxOrderNumber(tenantId: string): Promise<number> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(order_number FROM 5) AS INTEGER)), 0) AS max_num
       FROM kanban_cards
       WHERE tenant_id = $1 AND order_number ~ '^ORD-[0-9]+$'`,
      [tenantId],
    );
    return parseInt((result.rows[0]?.['max_num'] as string) ?? '0', 10);
  },

  async getMaxCotNumber(tenantId: string): Promise<number> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(order_number FROM 5) AS INTEGER)), 0) AS max_num
       FROM kanban_cards
       WHERE tenant_id = $1 AND order_number ~ '^COT-[0-9]+$'`,
      [tenantId],
    );
    return parseInt((result.rows[0]?.['max_num'] as string) ?? '0', 10);
  },

  async updateLastTimeAlertSentAt(tenantId: string, cardId: string): Promise<void> {
    await db.query(
      `UPDATE kanban_cards SET last_time_alert_sent_at = NOW(), updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, cardId],
    );
  },

  async countByStatus(tenantId: string): Promise<Record<string, number>> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT status, COUNT(*) AS count
       FROM kanban_cards
       WHERE tenant_id = $1
       GROUP BY status`,
      [tenantId],
    );
    const counts: Record<string, number> = {};
    for (const row of result.rows) {
      counts[row['status'] as string] = parseInt(row['count'] as string, 10);
    }
    return counts;
  },

  async updateLogistics(
    tenantId: string,
    cardId: string,
    fields: { shippingCost?: number | null; deliveryAddressId?: string | null },
  ): Promise<KanbanCard | null> {
    const setClauses: string[] = [];
    const values: unknown[] = [tenantId, cardId];

    if (fields.shippingCost !== undefined) {
      values.push(fields.shippingCost);
      setClauses.push(`shipping_cost = $${values.length}`);
    }
    if (fields.deliveryAddressId !== undefined) {
      values.push(fields.deliveryAddressId);
      setClauses.push(`delivery_address_id = $${values.length}`);
    }

    if (setClauses.length === 0) return this.getById(tenantId, cardId);

    setClauses.push('updated_at = NOW()');

    const result = await db.query<Record<string, unknown>>(
      `UPDATE kanban_cards SET ${setClauses.join(', ')}
       WHERE tenant_id = $1 AND id = $2
       RETURNING id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
                 is_blocked, items, order_number, stock_decremented,
                 delivery_address_id, logistics_type, shipping_cost,
                 status_changed_at, last_time_alert_sent_at, created_at, updated_at`,
      values,
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async deleteCard(tenantId: string, cardId: string): Promise<boolean> {
    const result = await db.query<Record<string, unknown>>(
      `DELETE FROM kanban_cards WHERE tenant_id = $1 AND id = $2`,
      [tenantId, cardId],
    );
    return (result.rowCount ?? 0) > 0;
  },
});
