import type { DbClient } from './base.repository.js';
import type {
  ExternalClient,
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
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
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
  };
}
