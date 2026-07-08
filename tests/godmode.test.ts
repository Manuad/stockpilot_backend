import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import pg from 'pg';
import { app } from '../src/app.js';
import type { UserRole } from '../src/models/user.model.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function registerTenant(suffix: string): Promise<{ tenantId: string; email: string }> {
  const email = `gm-${suffix}@test.com`;
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ tenantName: `GM Tenant ${suffix}`, email, password: 'TestPass123' });
  return { tenantId: res.body.data.tenantId as string, email };
}

async function createUserWithRole(tenantId: string, role: UserRole, suffix: string): Promise<{ email: string }> {
  const hash = await bcrypt.hash('TestPass123', 12);
  const email = `${role}-gm-${suffix}@test.com`;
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
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── POST /api/v1/godmode/impersonate/:tenantId ───────────────────────────────

describe('POST /api/v1/godmode/impersonate/:tenantId', () => {
  let godmodeTenantId: string;
  let targetTenantId: string;
  let godmodeEmail: string;
  let superAdminEmail: string;
  let godmodeToken: string;

  beforeAll(async () => {
    const ts = Date.now();

    // Tenant que aloja al usuario godmode
    const godmodeTenant = await registerTenant(`godmode-host-${ts}`);
    godmodeTenantId = godmodeTenant.tenantId;
    godmodeEmail = (await createUserWithRole(godmodeTenantId, 'godmode', `actor-${ts}`)).email;

    // Tenant objetivo a impersonar
    const targetTenant = await registerTenant(`target-${ts}`);
    targetTenantId = targetTenant.tenantId;
    superAdminEmail = targetTenant.email;

    godmodeToken = await loginAs(godmodeEmail);
  });

  afterAll(async () => {
    await cleanupTenant(godmodeTenantId);
    await cleanupTenant(targetTenantId);
  });

  it('retorna 200 con token de impersonación para rol godmode', async () => {
    const res = await request(app)
      .post(`/api/v1/godmode/impersonate/${targetTenantId}`)
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('token');

    const decoded = jwt.decode(res.body.data.token as string) as Record<string, unknown>;
    expect(decoded['isImpersonating']).toBe(true);
    expect(decoded['role']).toBe('godmode');
    expect(decoded['tenantId']).toBe(targetTenantId);
  });

  it('retorna 200 y el audit_log del tenant objetivo tiene entrada GODMODE_IMPERSONATION_START', async () => {
    const res = await request(app)
      .post(`/api/v1/godmode/impersonate/${targetTenantId}`)
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);

    const audit = await pool.query(
      `SELECT * FROM audit_log WHERE tenant_id = $1 AND action = 'GODMODE_IMPERSONATION_START' ORDER BY created_at DESC LIMIT 1`,
      [targetTenantId],
    );
    expect(audit.rows.length).toBeGreaterThan(0);
    const entry = audit.rows[0] as Record<string, unknown>;
    const payload = entry['payload'] as Record<string, unknown>;
    expect(payload['godmodeSession']).toBe(true);
    expect(payload['targetTenantId']).toBe(targetTenantId);
  });

  it('retorna 403 para rol super_admin (solo godmode puede impersonar)', async () => {
    const token = await loginAs(superAdminEmail);
    const res = await request(app)
      .post(`/api/v1/godmode/impersonate/${targetTenantId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 401 sin token de autenticación', async () => {
    const res = await request(app)
      .post(`/api/v1/godmode/impersonate/${targetTenantId}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('retorna 404 si el tenant objetivo no existe', async () => {
    const fakeUuid = '00000000-0000-4000-8000-000000000000';
    const res = await request(app)
      .post(`/api/v1/godmode/impersonate/${fakeUuid}`)
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TENANT_NOT_FOUND');
  });

  it('retorna 400 si el tenantId no es un UUID válido', async () => {
    const res = await request(app)
      .post('/api/v1/godmode/impersonate/no-es-un-uuid')
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

// ─── GET /api/v1/godmode/health ───────────────────────────────────────────────

describe('GET /api/v1/godmode/health', () => {
  let godmodeTenantId: string;
  let criticalAlertTenantId: string;
  let errorApiTenantId: string;
  let godmodeToken: string;
  let superAdminToken: string;
  let adminToken: string;

  beforeAll(async () => {
    const ts = Date.now();

    // Tenant que aloja al usuario godmode
    const godmodeTenant = await registerTenant(`health-gm-host-${ts}`);
    godmodeTenantId = godmodeTenant.tenantId;
    const gmUser = await createUserWithRole(godmodeTenantId, 'godmode', `health-actor-${ts}`);
    godmodeToken = await loginAs(gmUser.email);

    // Tenant con super_admin para test 403
    const saRes = await registerTenant(`health-sa-${ts}`);
    superAdminToken = await loginAs(saRes.email);

    // Tenant con admin para test 403
    const adminTenant = await registerTenant(`health-admin-host-${ts}`);
    const adminUser = await createUserWithRole(adminTenant.tenantId, 'admin', `health-admin-${ts}`);
    adminToken = await loginAs(adminUser.email);

    // Tenant con alerta crítica de stock
    const critTenant = await registerTenant(`health-crit-${ts}`);
    criticalAlertTenantId = critTenant.tenantId;
    await pool.query(
      `INSERT INTO inventory_items (tenant_id, sku, name, quantity, warning_threshold, critical_threshold, safe_threshold, alert_status)
       VALUES ($1, 'TEST-SKU-CRIT', 'Test Critical Item', 0, 10, 5, 15, 'critical')`,
      [criticalAlertTenantId],
    );

    // Tenant con error de API en audit_log
    const errTenant = await registerTenant(`health-err-${ts}`);
    errorApiTenantId = errTenant.tenantId;
    const errUserResult = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE tenant_id = $1 LIMIT 1',
      [errorApiTenantId],
    );
    const errActorId = errUserResult.rows[0]!.id;
    await pool.query(
      `INSERT INTO audit_log (tenant_id, action, payload, actor_id, created_at)
       VALUES ($1, 'ORDER_VALIDATION_FAILED', '{}', $2, NOW())`,
      [errorApiTenantId, errActorId],
    );
  });

  afterAll(async () => {
    await cleanupTenant(godmodeTenantId);
    await cleanupTenant(criticalAlertTenantId);
    await cleanupTenant(errorApiTenantId);
    // cleanupTenant para sa y admin tenants
    const saRes2 = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE name LIKE 'GM Tenant health-sa-%' LIMIT 1`);
    if (saRes2.rows[0]) await cleanupTenant(saRes2.rows[0].id);
    const adminRes2 = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE name LIKE 'GM Tenant health-admin-host-%' LIMIT 1`);
    if (adminRes2.rows[0]) await cleanupTenant(adminRes2.rows[0].id);
  });

  it('retorna 200 con las tres métricas para rol godmode', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('activeTenantCount');
    expect(res.body.data).toHaveProperty('tenantsWithCriticalAlerts');
    expect(res.body.data).toHaveProperty('tenantsWithApiErrors');
    expect(res.body.data.avgLatencyMs).toBeNull();
  });

  it('activeTenantCount refleja los tenants creados en el test', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);
    expect(typeof res.body.data.activeTenantCount).toBe('number');
    expect(res.body.data.activeTenantCount).toBeGreaterThanOrEqual(3);
  });

  it('tenantsWithCriticalAlerts incluye el tenant con alert_status critical', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);
    const ids = (res.body.data.tenantsWithCriticalAlerts as Array<{ id: string }>).map(t => t.id);
    expect(ids).toContain(criticalAlertTenantId);
  });

  it('tenantsWithApiErrors incluye el tenant con entradas de error en audit_log', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${godmodeToken}`);

    expect(res.status).toBe(200);
    const ids = (res.body.data.tenantsWithApiErrors as Array<{ id: string }>).map(t => t.id);
    expect(ids).toContain(errorApiTenantId);
  });

  it('retorna 403 para rol super_admin', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 403 para rol admin', async () => {
    const res = await request(app)
      .get('/api/v1/godmode/health')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 401 sin token de autenticación', async () => {
    const res = await request(app).get('/api/v1/godmode/health');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
