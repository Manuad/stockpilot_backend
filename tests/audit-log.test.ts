import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('Audit Log', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;

  const adminEmail = `audit-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Audit Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `audit-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('GET /audit-log con admin autenticado → retorna lista vacía para tenant sin operaciones adicionales', async () => {
    // El registro ya genera un entry en audit_log (TENANT_REGISTERED), así que verificamos estructura
    const res = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('meta');
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 20 });
    expect(typeof res.body.meta.total).toBe('number');
  });

  it('GET /audit-log retorna entradas con campos correctos', async () => {
    // Crear un artículo para generar más entradas en audit_log
    await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'AUDIT-SKU-001', name: 'Artículo Audit Test', warningThreshold: 5, criticalThreshold: 2, safeThreshold: 10 });

    const res = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);

    const entry = res.body.data[0] as Record<string, unknown>;
    expect(entry).toHaveProperty('id');
    expect(entry).toHaveProperty('actorLabel');
    expect(entry).toHaveProperty('action');
    expect(entry).toHaveProperty('payloadSummary');
    expect(entry).toHaveProperty('createdAt');
    expect(typeof entry['actorLabel']).toBe('string');
    expect(typeof entry['action']).toBe('string');
  });

  it('GET /audit-log ordenado por created_at DESC (más reciente primero)', async () => {
    const res = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ createdAt: string }>;
    if (data.length >= 2) {
      const first = new Date(data[0]!.createdAt).getTime();
      const second = new Date(data[1]!.createdAt).getTime();
      expect(first).toBeGreaterThanOrEqual(second);
    }
  });

  it('GET /audit-log paginación → ?page=1&limit=1 retorna 1 entrada y total correcto', async () => {
    const allRes = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${adminToken}`);
    const totalEntries = allRes.body.meta.total as number;

    const res = await request(app)
      .get('/api/v1/audit-log?page=1&limit=1')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.total).toBe(totalEntries);
    expect(res.body.meta.page).toBe(1);
    expect(res.body.meta.limit).toBe(1);
  });

  it('GET /audit-log con rol operativo → HTTP 403', async () => {
    const res = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${operativoToken}`);

    expect(res.status).toBe(403);
  });

  it('GET /audit-log sin token → HTTP 401', async () => {
    const res = await request(app).get('/api/v1/audit-log');
    expect(res.status).toBe(401);
  });

  it('DELETE /audit-log/:id → HTTP 404 (endpoint no existe — inmutabilidad garantizada)', async () => {
    const res = await request(app)
      .delete('/api/v1/audit-log/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('PUT /audit-log/:id → HTTP 404 (endpoint no existe — inmutabilidad garantizada)', async () => {
    const res = await request(app)
      .put('/api/v1/audit-log/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'TAMPERED' });

    expect(res.status).toBe(404);
  });
});

describe('Audit Log — acceso Godmode (AC-1)', () => {
  let godmodeTenantId: string;
  let targetTenantId: string;
  let impersonationToken: string;

  beforeAll(async () => {
    const ts = Date.now();

    // Crear tenant godmode host
    const gmReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: `GM Host ${ts}`, email: `gm-audit-host-${ts}@test.com`, password: 'TestPass123' });
    godmodeTenantId = gmReg.body.data.tenantId as string;

    const hash = await bcrypt.hash('TestPass123', 12);
    const gmEmail = `gm-audit-actor-${ts}@test.com`;
    await pool.query(
      'INSERT INTO users (tenant_id, email, role, password_hash) VALUES ($1, $2, $3, $4)',
      [godmodeTenantId, gmEmail, 'godmode', hash],
    );
    const gmLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: gmEmail, password: 'TestPass123' });
    const godmodeToken = gmLogin.body.data.token as string;

    // Crear tenant objetivo
    const targetReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: `GM Target ${ts}`, email: `gm-audit-target-${ts}@test.com`, password: 'TestPass123' });
    targetTenantId = targetReg.body.data.tenantId as string;

    // Obtener token de impersonación
    const impRes = await request(app)
      .post(`/api/v1/godmode/impersonate/${targetTenantId}`)
      .set('Authorization', `Bearer ${godmodeToken}`);
    impersonationToken = impRes.body.data.token as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [godmodeTenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [godmodeTenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [godmodeTenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [targetTenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [targetTenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [targetTenantId]);
  });

  it('GET /audit-log con token de impersonación Godmode → HTTP 200 con datos del tenant objetivo', async () => {
    const res = await request(app)
      .get('/api/v1/audit-log')
      .set('Authorization', `Bearer ${impersonationToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('meta');
    expect(Array.isArray(res.body.data)).toBe(true);
    // La impersonación generó un entry GODMODE_IMPERSONATION_START en el tenant objetivo
    expect(res.body.meta.total).toBeGreaterThan(0);
  });
});
