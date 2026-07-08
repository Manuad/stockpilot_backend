import type { DbClient } from './base.repository.js';
import type { ApiToken, ApiTokenStatus } from '../models/client.model.js';

function mapRow(row: Record<string, unknown>): ApiToken {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    externalClientId: row['external_client_id'] as string,
    tokenHash: row['token_hash'] as string,
    status: row['status'] as ApiTokenStatus,
    createdAt: row['created_at'] as string,
    revokedAt: (row['revoked_at'] as string | null) ?? null,
  };
}

export function tokenRepository(db: DbClient) {
  return {
    async create(tenantId: string, clientId: string, tokenHash: string): Promise<ApiToken> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO api_tokens (tenant_id, external_client_id, token_hash, status)
         VALUES ($1, $2, $3, 'active')
         RETURNING *`,
        [tenantId, clientId, tokenHash],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async findById(tenantId: string, id: string): Promise<ApiToken | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM api_tokens WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async findByClientId(tenantId: string, clientId: string): Promise<ApiToken[]> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM api_tokens WHERE tenant_id = $1 AND external_client_id = $2 ORDER BY created_at DESC',
        [tenantId, clientId],
      );
      return result.rows.map(mapRow);
    },

    async findByHash(tenantId: string, tokenHash: string): Promise<ApiToken | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM api_tokens WHERE tenant_id = $1 AND token_hash = $2',
        [tenantId, tokenHash],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async findByHashGlobal(tokenHash: string): Promise<ApiToken | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM api_tokens WHERE token_hash = $1',
        [tokenHash],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async updateStatus(
      tenantId: string,
      id: string,
      status: ApiTokenStatus,
      revokedAt?: Date | null,
    ): Promise<ApiToken | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE api_tokens
         SET status = $3, revoked_at = $4
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [tenantId, id, status, revokedAt ?? null],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },
  };
}
