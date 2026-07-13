import type { DbClient } from './base.repository.js';
import type {
  ExternalClient,
  TierSuggestion,
  TierSuggestionStatus,
  CreateExternalClientDto,
  UpdateExternalClientDto,
  ClientListParams,
  PaymentMode,
} from '../models/client.model.js';
import type { CampaignRecipient, CampaignZone, RecipientsFilters } from '../models/campaign.model.js';

function mapRow(row: Record<string, unknown>): ExternalClient {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    name: row['name'] as string,
    rfc: row['rfc'] as string,
    cfdiUse: (row['cfdi_use'] as string) ?? '',
    fiscalRegime: (row['fiscal_regime'] as string) ?? '',
    fiscalAddress: (row['fiscal_address'] as string) ?? '',
    email: (row['email'] as string) ?? '',
    phone1: (row['phone_1'] as string) ?? '',
    phone2: (row['phone_2'] as string) ?? '',
    paymentMode: row['payment_mode'] as PaymentMode,
    notes: (row['notes'] as string | null) ?? null,
    isActive: row['is_active'] as boolean,
    customerTierId: (row['customer_tier_id'] as string | null) ?? null,
    bimonthlyConsumption: parseFloat((row['bimonthly_consumption'] as string | number | undefined) as string ?? '0'),
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

function mapSuggestionRow(row: Record<string, unknown>): TierSuggestion {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    clientId: row['client_id'] as string,
    currentTierId: (row['current_tier_id'] as string | null) ?? null,
    suggestedTierId: row['suggested_tier_id'] as string,
    accumulatedConsumption: parseFloat(row['accumulated_consumption'] as string),
    status: row['status'] as TierSuggestionStatus,
    createdAt: row['created_at'] as string,
    resolvedAt: (row['resolved_at'] as string | null) ?? null,
  };
}

export function clientRepository(db: DbClient) {
  return {
    async findAll(tenantId: string, params: ClientListParams): Promise<{ items: ExternalClient[]; total: number }> {
      const page = params.page ?? 1;
      const limit = params.limit ?? 20;
      const offset = (page - 1) * limit;
      let whereClause = 'WHERE tenant_id = $1';
      const values: unknown[] = [tenantId];
      if (params.q) {
        values.push(`%${params.q}%`);
        whereClause += ` AND (name ILIKE $${values.length} OR rfc ILIKE $${values.length})`;
      }
      const countResult = await db.query<Record<string, unknown>>(
        `SELECT COUNT(*) FROM external_clients ${whereClause}`,
        values,
      );
      const total = parseInt(countResult.rows[0]?.['count'] as string, 10);
      values.push(limit, offset);
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM external_clients ${whereClause} ORDER BY name ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );
      return { items: result.rows.map(mapRow), total };
    },

    async findById(tenantId: string, id: string): Promise<ExternalClient | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM external_clients WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async create(tenantId: string, dto: CreateExternalClientDto): Promise<ExternalClient> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO external_clients
          (tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, phone_2, payment_mode, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          tenantId,
          dto.name,
          dto.rfc,
          dto.cfdiUse ?? '',
          dto.fiscalRegime ?? '',
          dto.fiscalAddress ?? '',
          dto.email ?? '',
          dto.phone1 ?? '',
          dto.phone2 ?? '',
          dto.paymentMode ?? 'prepaid',
          dto.notes ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async findEmailById(tenantId: string, clientId: string): Promise<string | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT email FROM external_clients WHERE tenant_id = $1 AND id = $2',
        [tenantId, clientId],
      );
      const email = result.rows[0]?.['email'] as string | undefined;
      return email && email.trim() !== '' ? email : null;
    },

    async findForCampaign(tenantId: string, filters: RecipientsFilters): Promise<{ items: CampaignRecipient[]; total: number }> {
      const page = filters.page ?? 1;
      const limit = filters.limit ?? 50;
      const offset = (page - 1) * limit;

      const values: unknown[] = [tenantId];

      let whereExtra = '';
      if (filters.zone && filters.zone.length > 0) {
        const placeholders = filters.zone.map((_, i) => `$${values.length + 1 + i}`).join(', ');
        values.push(...filters.zone);
        whereExtra += ` AND ec.locality IN (${placeholders})`;
      }
      if (filters.excludeDebt) {
        whereExtra += ` AND (ec.debt IS NULL OR ec.debt = 0)`;
      }

      const sortDir = filters.sort === 'consumption_asc' ? 'ASC' : 'DESC';

      const baseCte = `
        WITH ranked AS (
          SELECT
            ec.id,
            ec.name,
            ec.email,
            ec.locality,
            COALESCE(ec.debt, 0)::float AS debt,
            CASE
              WHEN COUNT(kc.id) FILTER (
                WHERE kc.status = 'done' AND kc.updated_at >= NOW() - INTERVAL '90 days'
              ) >= 3 THEN 'high'
              WHEN COUNT(kc.id) FILTER (
                WHERE kc.status = 'done' AND kc.updated_at >= NOW() - INTERVAL '90 days'
              ) BETWEEN 1 AND 2 THEN 'medium'
              ELSE 'low'
            END AS consumption_level
          FROM external_clients ec
          LEFT JOIN kanban_cards kc ON kc.external_client_id = ec.id
          WHERE ec.tenant_id = $1 AND ec.is_active = true${whereExtra}
          GROUP BY ec.id
        )
      `;

      const countResult = await db.query<Record<string, unknown>>(
        `${baseCte} SELECT COUNT(*) FROM ranked`,
        values,
      );
      const total = parseInt(countResult.rows[0]?.['count'] as string, 10);

      const orderSql = `CASE consumption_level WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ${sortDir}`;

      values.push(limit, offset);
      const result = await db.query<Record<string, unknown>>(
        `${baseCte} SELECT * FROM ranked ORDER BY ${orderSql} LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );

      const items: CampaignRecipient[] = result.rows.map((r) => ({
        id: r['id'] as string,
        name: r['name'] as string,
        email: r['email'] as string,
        locality: (r['locality'] as string | null) ?? null,
        consumptionLevel: r['consumption_level'] as CampaignRecipient['consumptionLevel'],
        debt: parseFloat(r['debt'] as string),
      }));

      return { items, total };
    },

    async findZones(tenantId: string): Promise<CampaignZone[]> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT locality AS zone, COUNT(*)::int AS count
         FROM external_clients
         WHERE tenant_id = $1 AND is_active = true AND locality IS NOT NULL AND locality <> ''
         GROUP BY locality
         ORDER BY locality ASC`,
        [tenantId],
      );
      return result.rows.map((r) => ({
        zone: r['zone'] as string,
        count: r['count'] as number,
      }));
    },

    async update(tenantId: string, id: string, dto: Partial<UpdateExternalClientDto>): Promise<ExternalClient | null> {
      const setClauses: string[] = [];
      const values: unknown[] = [tenantId, id];

      const fieldMap: Array<[keyof UpdateExternalClientDto, string]> = [
        ['name', 'name'],
        ['rfc', 'rfc'],
        ['cfdiUse', 'cfdi_use'],
        ['fiscalRegime', 'fiscal_regime'],
        ['fiscalAddress', 'fiscal_address'],
        ['email', 'email'],
        ['phone1', 'phone_1'],
        ['phone2', 'phone_2'],
        ['paymentMode', 'payment_mode'],
        ['notes', 'notes'],
        ['isActive', 'is_active'],
        ['customerTierId', 'customer_tier_id'],
      ];

      for (const [dtoKey, col] of fieldMap) {
        if (dto[dtoKey] !== undefined) {
          values.push(dto[dtoKey]);
          setClauses.push(`${col} = $${values.length}`);
        }
      }

      if (setClauses.length === 0) return this.findById(tenantId, id);

      setClauses.push('updated_at = NOW()');

      const result = await db.query<Record<string, unknown>>(
        `UPDATE external_clients SET ${setClauses.join(', ')} WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        values,
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async updateBimonthlyConsumption(tenantId: string, clientId: string, consumption: number): Promise<void> {
      await db.query(
        'UPDATE external_clients SET bimonthly_consumption = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3',
        [consumption, tenantId, clientId],
      );
    },

    async resetAllBimonthlyConsumption(tenantId: string): Promise<void> {
      await db.query(
        'UPDATE external_clients SET bimonthly_consumption = 0, updated_at = NOW() WHERE tenant_id = $1',
        [tenantId],
      );
    },

    async findPendingSuggestion(tenantId: string, clientId: string, suggestedTierId: string): Promise<TierSuggestion | null> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM tier_suggestions
         WHERE tenant_id = $1 AND client_id = $2 AND suggested_tier_id = $3 AND status = 'pending'
         LIMIT 1`,
        [tenantId, clientId, suggestedTierId],
      );
      const row = result.rows[0];
      return row ? mapSuggestionRow(row) : null;
    },

    async findPendingSuggestionForClient(tenantId: string, clientId: string): Promise<TierSuggestion | null> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM tier_suggestions
         WHERE tenant_id = $1 AND client_id = $2 AND status = 'pending'
         ORDER BY created_at DESC LIMIT 1`,
        [tenantId, clientId],
      );
      const row = result.rows[0];
      return row ? mapSuggestionRow(row) : null;
    },

    async createTierSuggestion(
      tenantId: string,
      clientId: string,
      currentTierId: string | null,
      suggestedTierId: string,
      accumulatedConsumption: number,
    ): Promise<TierSuggestion> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO tier_suggestions (tenant_id, client_id, current_tier_id, suggested_tier_id, accumulated_consumption)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [tenantId, clientId, currentTierId, suggestedTierId, accumulatedConsumption],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapSuggestionRow(row);
    },

    async resolveSuggestion(tenantId: string, clientId: string, newStatus: 'approved' | 'rejected'): Promise<TierSuggestion | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE tier_suggestions
         SET status = $1, resolved_at = NOW()
         WHERE tenant_id = $2 AND client_id = $3 AND status = 'pending'
         RETURNING *`,
        [newStatus, tenantId, clientId],
      );
      const row = result.rows[0];
      return row ? mapSuggestionRow(row) : null;
    },
  };
}
