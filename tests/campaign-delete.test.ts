import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

afterAll(async () => {
  await pool.end();
});

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM campaign_recipients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

// ─── Story 8.7: Eliminación de campañas borrador ──────────────────────────────

describe('Story 8.7 — DELETE /api/v1/campaigns/:id sobre borrador → 204 (subtask 1.5)', () => {
  let tenantId: string;
  let adminToken: string;
  let campaignId: string;

  const adminEmail = `s87-del-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S87 Delete Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Borrador a eliminar', subject: 'Asunto borrador' });
    expect(campRes.status).toBe(201);
    campaignId = campRes.body.data.id as string;
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('DELETE /api/v1/campaigns/:id sobre borrador retorna 204 (subtask 1.5)', async () => {
    const res = await request(app)
      .delete(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(204);
  });

  it('campaña eliminada ya no aparece en GET /api/v1/campaigns (subtask 1.8)', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = (res.body.data as Array<{ id: string }>).map(c => c.id);
    expect(ids).not.toContain(campaignId);
  });
});

describe('Story 8.7 — DELETE sobre campaña sent → 409 con CAMPAIGN_NOT_DRAFT (subtask 1.6)', () => {
  let tenantId: string;
  let adminToken: string;
  let campaignId: string;

  const adminEmail = `s87-sent-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S87 Sent Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    // Crear campaña y ponerla en estado 'sent' directamente en la BD
    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña enviada', subject: 'Asunto enviado' });
    expect(campRes.status).toBe(201);
    campaignId = campRes.body.data.id as string;

    await pool.query(
      `UPDATE campaigns SET status = 'sent', sent_at = NOW(), recipient_count = 1 WHERE id = $1`,
      [campaignId],
    );
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('DELETE sobre campaña sent retorna 409 con code CAMPAIGN_NOT_DRAFT (subtask 1.6)', async () => {
    const res = await request(app)
      .delete(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CAMPAIGN_NOT_DRAFT');
  });
});

describe('Story 8.7 — DELETE campaña de otro tenant → 404 (subtask 1.7)', () => {
  let tenantId: string;
  let otherTenantId: string;
  let adminToken: string;
  let otherAdminToken: string;
  let campaignId: string;

  const adminEmail = `s87-own-${Date.now()}@example.com`;
  const otherEmail = `s87-other-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S87 Owner Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S87 Other Tenant', email: otherEmail, password });
    expect(regOther.status).toBe(201);
    otherTenantId = regOther.body.data.tenantId as string;
    const loginOther = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    otherAdminToken = loginOther.body.data.token as string;

    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña del owner', subject: 'Asunto owner' });
    expect(campRes.status).toBe(201);
    campaignId = campRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
    await cleanupTenant(otherTenantId);
  });

  it('DELETE campaña de otro tenant retorna 404 (subtask 1.7)', async () => {
    const res = await request(app)
      .delete(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${otherAdminToken}`);

    expect(res.status).toBe(404);
  });
});
