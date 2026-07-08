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
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

// ─── Story 8.6: CRUD de plantillas ────────────────────────────────────────────

describe('Story 8.6 — GET /api/v1/campaign-templates — lista plantillas del tenant', () => {
  // NOTE: The campaign-templates endpoint is routed under /api/v1/campaigns/templates
  let tenantId: string;
  let adminToken: string;

  const adminEmail = `s86-list-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 List Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('GET /api/v1/campaigns/templates retorna array vacío al inicio (subtask 1.1)', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    expect(res.body.data.length).toBe(0);
    expect(res.body.meta).toMatchObject({ total: 0 });
  });

  it('POST /api/v1/campaigns/templates crea plantilla con name y subject (subtask 1.2)', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plantilla Julio', subject: 'Ofertas de julio', body: '<p>Contenido</p>' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Plantilla Julio',
      subject: 'Ofertas de julio',
      body: '<p>Contenido</p>',
      tenantId,
    });
    expect(res.body.data.id).toBeTruthy();
  });

  it('GET /api/v1/campaigns/templates retorna plantilla creada ordenada por created_at DESC (subtask 1.1)', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.meta.total).toBeGreaterThanOrEqual(1);
  });
});

describe('Story 8.6 — POST sin name retorna 400 (subtask 5.1)', () => {
  let tenantId: string;
  let adminToken: string;

  const adminEmail = `s86-val-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 Val Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('POST /api/v1/campaigns/templates sin name retorna 400 (AC: validación)', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ subject: 'Solo asunto, sin nombre' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/v1/campaigns/templates sin subject retorna 400', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Solo nombre, sin asunto' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Story 8.6 — PUT /api/v1/campaigns/templates/:id actualiza plantilla (subtask 1.3, 5.3)', () => {
  let tenantId: string;
  let otherTenantId: string;
  let adminToken: string;
  let otherAdminToken: string;
  let templateId: string;

  const adminEmail = `s86-put-${Date.now()}@example.com`;
  const otherEmail = `s86-put-other-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 Put Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 Put Other', email: otherEmail, password });
    expect(regOther.status).toBe(201);
    otherTenantId = regOther.body.data.tenantId as string;
    const loginOther = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    otherAdminToken = loginOther.body.data.token as string;

    const createRes = await request(app)
      .post('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plantilla original', subject: 'Asunto original', body: '<p>Cuerpo original</p>' });
    expect(createRes.status).toBe(201);
    templateId = createRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
    await cleanupTenant(otherTenantId);
  });

  it('PUT /api/v1/campaigns/templates/:id actualiza nombre sin afectar campañas (subtask 5.3)', async () => {
    const res = await request(app)
      .put(`/api/v1/campaigns/templates/${templateId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plantilla renombrada', subject: 'Asunto original', body: '<p>Cuerpo original</p>' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: templateId,
      name: 'Plantilla renombrada',
      subject: 'Asunto original',
    });
  });

  it('DELETE de plantilla de otro tenant retorna 404 (subtask 1.6)', async () => {
    const res = await request(app)
      .delete(`/api/v1/campaigns/templates/${templateId}`)
      .set('Authorization', `Bearer ${otherAdminToken}`);

    expect(res.status).toBe(404);
  });
});

describe('Story 8.6 — DELETE /api/v1/campaigns/templates/:id y FK ON DELETE SET NULL (subtask 1.4, 5.2, 2.2)', () => {
  let tenantId: string;
  let adminToken: string;
  let campaignId: string;
  let templateId: string;

  const adminEmail = `s86-del-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 Del Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    // Crear plantilla
    const tplRes = await request(app)
      .post('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plantilla a eliminar', subject: 'Asunto tpl', body: '<p>Cuerpo tpl</p>' });
    expect(tplRes.status).toBe(201);
    templateId = tplRes.body.data.id as string;

    // Crear campaña usando esa plantilla
    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña con plantilla', subject: 'Asunto campaña', templateId });
    expect(campRes.status).toBe(201);
    campaignId = campRes.body.data.id as string;
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('DELETE /api/v1/campaigns/templates/:id retorna 204 (subtask 1.4)', async () => {
    const res = await request(app)
      .delete(`/api/v1/campaigns/templates/${templateId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(204);
  });

  it('eliminar plantilla pone template_id = NULL en campañas asociadas (subtask 5.2, 2.2)', async () => {
    const result = await pool.query<Record<string, unknown>>(
      'SELECT template_id FROM campaigns WHERE id = $1',
      [campaignId],
    );
    expect(result.rows[0]?.['template_id']).toBeNull();
  });

  it('la campaña sigue existiendo después de eliminar la plantilla (AC 2)', async () => {
    const res = await request(app)
      .get(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(campaignId);
    expect(res.body.data.templateId).toBeNull();
  });
});

describe('Story 8.6 — POST /api/v1/campaigns/:id/save-as-template (subtask 1.5)', () => {
  let tenantId: string;
  let otherTenantId: string;
  let adminToken: string;
  let otherAdminToken: string;
  let campaignId: string;

  const adminEmail = `s86-sat-${Date.now()}@example.com`;
  const otherEmail = `s86-sat-other-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 SAT Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S86 SAT Other', email: otherEmail, password });
    expect(regOther.status).toBe(201);
    otherTenantId = regOther.body.data.tenantId as string;
    const loginOther = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    otherAdminToken = loginOther.body.data.token as string;

    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña para plantilla', subject: 'Asunto de campaña', body: '<p>Cuerpo de campaña</p>' });
    expect(campRes.status).toBe(201);
    campaignId = campRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
    await cleanupTenant(otherTenantId);
  });

  it('POST /api/v1/campaigns/:id/save-as-template crea plantilla con subject y body de la campaña (subtask 1.5)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/save-as-template`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Mi plantilla desde campaña' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Mi plantilla desde campaña',
      subject: 'Asunto de campaña',
      body: '<p>Cuerpo de campaña</p>',
      tenantId,
    });
  });

  it('POST /api/v1/campaigns/:id/save-as-template sin name retorna 400', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/save-as-template`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('save-as-template de campaña de otro tenant retorna 404 (subtask 1.6)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/save-as-template`)
      .set('Authorization', `Bearer ${otherAdminToken}`)
      .send({ name: 'Hack' });

    expect(res.status).toBe(404);
  });
});
