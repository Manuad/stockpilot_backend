import type { DbClient } from './base.repository.js';
import type { Tenant } from '../models/tenant.model.js';

const mapRow = (row: Record<string, unknown>): Tenant => {
  const t: Tenant = {
    id: row['id'] as string,
    name: row['name'] as string,
    maxUsers: row['max_users'] as number,
    createdAt: row['created_at'] as Date,
  };
  const smtp = row['smtp_config_encrypted'];
  if (typeof smtp === 'string') t.smtpConfigEncrypted = smtp;
  return t;
};

export const tenantRepository = (db: DbClient) => ({
  async findById(id: string): Promise<Tenant | null> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, name, smtp_config_encrypted, max_users, created_at FROM tenants WHERE id = $1',
      [id],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async create(name: string): Promise<Tenant> {
    const result = await db.query<Record<string, unknown>>(
      'INSERT INTO tenants (name) VALUES ($1) RETURNING id, name, smtp_config_encrypted, max_users, created_at',
      [name],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Insert did not return a row');
    return mapRow(row);
  },
});
