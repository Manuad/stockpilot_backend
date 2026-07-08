import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import pg from 'pg';
import { app } from '../src/app.js';
import type { UserRole } from '../src/models/user.model.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

interface TenantCtx {
  tenantId: string;
  superAdminEmail: string;
}

async function registerTenant(suffix: string): Promise<TenantCtx> {
  const email = `rbac-sa-${suffix}@test.com`;
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ tenantName: `RBAC Tenant ${suffix}`, email, password: 'TestPass123' });
  return { tenantId: res.body.data.tenantId as string, superAdminEmail: email };
}

async function createUserWithRole(tenantId: string, role: UserRole, suffix: string): Promise<{ email: string }> {
  const hash = await bcrypt.hash('TestPass123', 12);
  const email = `${role}-${suffix}@test.com`;
  await pool.query(
    'INSERT INTO users (tenant_id, email, role, password_hash) VALUES ($1, $2, $3, $4)',
    [tenantId, email, role, hash],
  );
  return { email };
}

async function loginAs(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'TestPass123' });
  return res.body.data.token as string;
}

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── GET /api/v1/clients — RBAC ──────────────────────────────────────────────

describe('GET /api/v1/clients — RBAC', () => {
  let ctx: TenantCtx;
  let operativoEmail: string;
  let adminEmail: string;

  beforeAll(async () => {
    ctx = await registerTenant(`clients-${Date.now()}`);
    operativoEmail = (await createUserWithRole(ctx.tenantId, 'operativo', `op-${Date.now()}`)).email;
    adminEmail = (await createUserWithRole(ctx.tenantId, 'admin', `adm-${Date.now()}`)).email;
  });

  afterAll(async () => {
    await cleanupTenant(ctx.tenantId);
  });

  it('retorna 403 FORBIDDEN para rol operativo', async () => {
    const token = await loginAs(operativoEmail);
    const res = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 200 para rol admin', async () => {
    const token = await loginAs(adminEmail);
    const res = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('retorna 200 para rol super_admin', async () => {
    const token = await loginAs(ctx.superAdminEmail);
    const res = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app).get('/api/v1/clients');
    expect(res.status).toBe(401);
  });
});

// ─── POST /api/v1/users — Gestión de usuarios ────────────────────────────────

describe('POST /api/v1/users — gestión de usuarios', () => {
  let ctx: TenantCtx;
  let adminEmail: string;

  beforeAll(async () => {
    ctx = await registerTenant(`users-${Date.now()}`);
    adminEmail = (await createUserWithRole(ctx.tenantId, 'admin', `adm-${Date.now()}`)).email;
  });

  afterAll(async () => {
    await cleanupTenant(ctx.tenantId);
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .send({ email: 'nuevo@test.com', role: 'operativo', password: 'Pass12345' });
    expect(res.status).toBe(401);
  });

  it('retorna 403 para rol admin (solo super_admin puede crear usuarios)', async () => {
    const token = await loginAs(adminEmail);
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'nuevo@test.com', role: 'operativo', password: 'Pass12345' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 201 para super_admin con datos válidos', async () => {
    const token = await loginAs(ctx.superAdminEmail);
    const email = `nuevo-${Date.now()}@test.com`;
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email, role: 'operativo', password: 'Pass12345' });
    expect(res.status).toBe(201);
    expect(res.body.data).toHaveProperty('userId');
    expect(res.body.data.email).toBe(email);
    expect(res.body.data.role).toBe('operativo');
  });

  it('retorna 400 VALIDATION_ERROR con password corta', async () => {
    const token = await loginAs(ctx.superAdminEmail);
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'x@test.com', role: 'operativo', password: '123' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

// ─── POST /api/v1/users — Límite de 5 usuarios ───────────────────────────────

describe('POST /api/v1/users — límite de 5 usuarios por tenant', () => {
  let ctx: TenantCtx;

  beforeAll(async () => {
    ctx = await registerTenant(`limit-${Date.now()}`);
    // Tenant ya tiene 1 usuario (super_admin). Creamos 3 más para llegar a 4 total.
    for (let i = 0; i < 3; i++) {
      await createUserWithRole(ctx.tenantId, 'operativo', `op-limit-${i}-${Date.now()}`);
    }
  });

  afterAll(async () => {
    await cleanupTenant(ctx.tenantId);
  });

  it('retorna 201 cuando hay 4 usuarios (crea el quinto)', async () => {
    const token = await loginAs(ctx.superAdminEmail);
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: `fifth-${Date.now()}@test.com`, role: 'admin', password: 'Pass12345' });
    expect(res.status).toBe(201);
  });

  it('retorna 400 USER_LIMIT_REACHED cuando hay 5 usuarios', async () => {
    const token = await loginAs(ctx.superAdminEmail);
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: `sixth-${Date.now()}@test.com`, role: 'operativo', password: 'Pass12345' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('USER_LIMIT_REACHED');
  });
});
