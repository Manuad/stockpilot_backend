import { describe, it, expect, afterAll } from 'vitest';
import pg from 'pg';

const { Pool } = pg;

const DB_URL = process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'];

if (!DB_URL) {
  throw new Error('DATABASE_URL_TEST or DATABASE_URL must be set to run migration tests');
}

const pool = new Pool({ connectionString: DB_URL });

afterAll(async () => {
  await pool.end();
});

describe('Schema structure', () => {
  it('tenants table exists with required columns', async () => {
    const res = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tenants'
      ORDER BY column_name
    `);
    const cols = res.rows.map((r: { column_name: string }) => r.column_name);
    expect(cols).toContain('id');
    expect(cols).toContain('name');
    expect(cols).toContain('max_users');
    expect(cols).toContain('created_at');
  });

  it('users table exists with required columns', async () => {
    const res = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users'
      ORDER BY column_name
    `);
    const cols = res.rows.map((r: { column_name: string }) => r.column_name);
    expect(cols).toContain('id');
    expect(cols).toContain('tenant_id');
    expect(cols).toContain('email');
    expect(cols).toContain('role');
    expect(cols).toContain('password_hash');
  });

  it('audit_log table exists with required columns', async () => {
    const res = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'audit_log'
      ORDER BY column_name
    `);
    const cols = res.rows.map((r: { column_name: string }) => r.column_name);
    expect(cols).toContain('id');
    expect(cols).toContain('tenant_id');
    expect(cols).toContain('actor_id');
    expect(cols).toContain('action');
    expect(cols).toContain('payload');
  });

  it('user_role enum has expected values', async () => {
    const res = await pool.query(`
      SELECT enumlabel
      FROM pg_enum
      JOIN pg_type ON pg_enum.enumtypid = pg_type.oid
      WHERE pg_type.typname = 'user_role'
      ORDER BY enumlabel
    `);
    const values = res.rows.map((r: { enumlabel: string }) => r.enumlabel);
    expect(values).toEqual(['admin', 'godmode', 'operativo', 'super_admin']);
  });

  it('indexes exist', async () => {
    const res = await pool.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
      ORDER BY indexname
    `);
    const indexes = res.rows.map((r: { indexname: string }) => r.indexname);
    expect(indexes).toContain('idx_users_tenant');
    expect(indexes).toContain('idx_audit_log_tenant');
  });

  it('postgis extension is installed', async () => {
    const res = await pool.query(`
      SELECT extname FROM pg_extension WHERE extname = 'postgis'
    `);
    expect(res.rows.length).toBe(1);
  });
});
