import type { DbClient } from './base.repository.js';
import type { User, CreateUserDto, UserRole } from '../models/user.model.js';

const mapRow = (row: Record<string, unknown>): User => ({
  id: row['id'] as string,
  tenantId: row['tenant_id'] as string,
  email: row['email'] as string,
  role: row['role'] as UserRole,
  passwordHash: row['password_hash'] as string,
  createdAt: row['created_at'] as Date,
});

export const userRepository = (db: DbClient) => ({
  async findByEmail(tenantId: string, email: string): Promise<User | null> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, tenant_id, email, role, password_hash, created_at FROM users WHERE tenant_id = $1 AND email = $2',
      [tenantId, email],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async findById(tenantId: string, userId: string): Promise<User | null> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, tenant_id, email, role, password_hash, created_at FROM users WHERE tenant_id = $1 AND id = $2',
      [tenantId, userId],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  // Exception to tenant_id invariant: login has no JWT yet, email uniqueness is enforced at DB level per tenant
  async findByEmailGlobal(email: string): Promise<User | null> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, tenant_id, email, role, password_hash, created_at FROM users WHERE email = $1 LIMIT 1',
      [email],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async countByTenant(tenantId: string): Promise<number> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT COUNT(*) AS count FROM users WHERE tenant_id = $1',
      [tenantId],
    );
    const row = result.rows[0];
    return parseInt((row?.['count'] as string) ?? '0', 10);
  },

  async listByTenant(tenantId: string): Promise<Array<{ id: string; email: string; role: UserRole }>> {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, email, role FROM users WHERE tenant_id = $1 ORDER BY email ASC',
      [tenantId],
    );
    return result.rows.map(row => ({
      id: row['id'] as string,
      email: row['email'] as string,
      role: row['role'] as UserRole,
    }));
  },

  async findEmailsByRole(tenantId: string, roles: UserRole[]): Promise<string[]> {
    const result = await db.query<Record<string, unknown>>(
      "SELECT email FROM users WHERE tenant_id = $1 AND role = ANY($2::user_role[]) AND email != '' ORDER BY email ASC",
      [tenantId, roles],
    );
    return result.rows.map(row => row['email'] as string);
  },

  async create(tenantId: string, data: CreateUserDto): Promise<User> {
    const result = await db.query<Record<string, unknown>>(
      `INSERT INTO users (tenant_id, email, role, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, tenant_id, email, role, password_hash, created_at`,
      [tenantId, data.email, data.role, data.passwordHash],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Insert did not return a row');
    return mapRow(row);
  },
});
