import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unit: CampaignService.list filtra por tenant ─────────────────────────────

describe('CampaignService — unit: list filtra por tenant', () => {
  let tenantAToken: string;
  let tenantAId: string;
  let tenantBToken: string;
  let tenantBId: string;

  const emailA = `campaign-a-${Date.now()}@example.com`;
  const emailB = `campaign-b-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regA = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Campaign Tenant A', email: emailA, password });
    expect(regA.status).toBe(201);
    tenantAId = regA.body.data.tenantId as string;
    const loginA = await request(app).post('/api/v1/auth/login').send({ email: emailA, password });
    tenantAToken = loginA.body.data.token as string;

    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Campaign Tenant B', email: emailB, password });
    expect(regB.status).toBe(201);
    tenantBId = regB.body.data.tenantId as string;
    const loginB = await request(app).post('/api/v1/auth/login').send({ email: emailB, password });
    tenantBToken = loginB.body.data.token as string;

    // Crear campaña en Tenant A
    await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ name: 'Campaña A', subject: 'Asunto A' });
  });

  afterAll(async () => {
    await cleanupTenant(tenantAId);
    await cleanupTenant(tenantBId);
  });

  it('Tenant B no ve campañas de Tenant A', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns')
      .set('Authorization', `Bearer ${tenantBToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });
});

// ─── Integración: control de acceso RBAC ─────────────────────────────────────

describe('GET /api/v1/campaigns — control de acceso RBAC', () => {
  let tenantId: string;
  let operativoToken: string;
  let adminToken: string;

  const superAdminEmail = `campaign-sa-${Date.now()}@example.com`;
  const operativoEmail  = `campaign-op-${Date.now()}@example.com`;
  const adminEmail      = `campaign-adm-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Campaign RBAC Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: operativoEmail, password, role: 'operativo' });
    const opLogin = await request(app).post('/api/v1/auth/login').send({ email: operativoEmail, password });
    operativoToken = opLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('operativo GET /api/v1/campaigns → 403', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns')
      .set('Authorization', `Bearer ${operativoToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('operativo POST /api/v1/campaigns → 403', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ name: 'Campaña ilegal', subject: 'Asunto' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('admin GET /api/v1/campaigns → 200', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    expect(res.body.meta).toMatchObject({ total: expect.any(Number), page: 1, limit: 20 });
  });

  it('admin POST /api/v1/campaigns → 201 con status draft', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña Julio', subject: 'Ofertas de julio' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Campaña Julio',
      subject: 'Ofertas de julio',
      status: 'draft',
    });
    expect(res.body.data.tenantId).toBe(tenantId);
  });

  it('sin token → 401', async () => {
    const res = await request(app).get('/api/v1/campaigns');
    expect(res.status).toBe(401);
  });
});

// ─── Integración: campaign-signals en dashboard ───────────────────────────────

describe('GET /api/v1/dashboard/campaign-signals', () => {
  let tenantId: string;
  let adminToken: string;
  let operativoToken: string;

  const superAdminEmail = `signals-sa-${Date.now()}@example.com`;
  const adminEmail      = `signals-adm-${Date.now()}@example.com`;
  const operativoEmail  = `signals-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Signals Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: operativoEmail, password, role: 'operativo' });
    const opLogin = await request(app).post('/api/v1/auth/login').send({ email: operativoEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('admin GET /api/v1/dashboard/campaign-signals → 200 con array', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/campaign-signals')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    if (res.body.data.length > 0) {
      expect(res.body.data[0]).toMatchObject({
        zone: expect.any(String),
        clientCount: expect.any(Number),
      });
    }
  });

  it('operativo GET /api/v1/dashboard/campaign-signals → 403', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/campaign-signals')
      .set('Authorization', `Bearer ${operativoToken}`);
    expect(res.status).toBe(403);
  });
});

// ─── Story 8.3: PUT /:id, autosave y subida de imágenes ──────────────────────

describe('Story 8.3 — PUT /api/v1/campaigns/:id y autosave', () => {
  let tenantId: string;
  let adminToken: string;
  let otherTenantToken: string;
  let campaignId: string;

  const adminEmail = `s83-admin-${Date.now()}@example.com`;
  const otherEmail = `s83-other-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // Tenant principal
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S83 Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    // Otro tenant para prueba de aislamiento
    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S83 Other Tenant', email: otherEmail, password });
    expect(regOther.status).toBe(201);
    const otherTenantId = regOther.body.data.tenantId as string;
    const loginOther = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    otherTenantToken = loginOther.body.data.token as string;
    void otherTenantId;

    // Crear campaña
    const createRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña inicial', subject: 'Asunto inicial' });
    expect(createRes.status).toBe(201);
    campaignId = createRes.body.data.id as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('PUT /api/v1/campaigns/:id actualiza campos correctamente (AC 5.1)', async () => {
    const res = await request(app)
      .put(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña actualizada', subject: 'Asunto actualizado', body: '<p>Contenido HTML</p>' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: campaignId,
      name: 'Campaña actualizada',
      subject: 'Asunto actualizado',
      body: '<p>Contenido HTML</p>',
    });
  });

  it('PUT /api/v1/campaigns/:id de otro tenant retorna 404 (AC 1.4)', async () => {
    const res = await request(app)
      .put(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${otherTenantToken}`)
      .send({ name: 'Hack', subject: 'Hack subject' });

    expect(res.status).toBe(404);
  });

  it('POST /api/v1/campaigns/:id/autosave acepta payload parcial sin name ni subject (AC 5.2)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/autosave`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: '<p>Guardado automático parcial</p>' });

    expect(res.status).toBe(200);
    expect(res.body.data.body).toBe('<p>Guardado automático parcial</p>');
  });

  it('POST /api/v1/campaigns/:id/autosave acepta payload vacío sin error (AC 5.2)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/autosave`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(200);
  });

  it('GET /api/v1/campaigns/templates retorna array del tenant (AC 4)', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/templates')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
  });
});

describe('Story 8.3 — POST /api/v1/campaigns/images', () => {
  let adminToken: string;
  let tenantId: string;

  const adminEmail = `s83-img-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S83 Img Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('subida de archivo no permitido (txt) retorna 400 (AC 5.3)', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('image', Buffer.from('fake content'), { filename: 'test.txt', contentType: 'text/plain' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_ERROR');
  });

  it('subida sin archivo retorna 400', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_ERROR');
  });

  it('subida de PNG válido retorna 201 con url (AC 2)', async () => {
    // PNG mínimo 1x1 pixel
    const minPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
      '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
      'hex',
    );

    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('image', minPng, { filename: 'test.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(res.body.data.url).toMatch(/^https?:\/\/.+\/uploads\/campaigns\/.+\.png$/);
  });
});

// ─── Story 8.5: Historial y duplicado de campañas ────────────────────────────

describe('Story 8.5 — GET /api/v1/campaigns lista historial ordenado', () => {
  let tenantId: string;
  let adminToken: string;

  const adminEmail = `s85-list-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S85 List Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    // Crear dos campañas en orden
    await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Primera campaña', subject: 'Asunto 1' });
    await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Segunda campaña', subject: 'Asunto 2' });
  });

  afterAll(async () => {
    await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('GET /api/v1/campaigns retorna campañas del tenant ordenadas por fecha desc (AC 1)', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    expect(res.body.meta).toMatchObject({ total: 2, page: 1, limit: 20 });

    const items = res.body.data as Array<{ name: string; createdAt: string; status: string; sentAt: unknown; recipientCount: unknown }>;
    expect(items.length).toBe(2);
    // Ordenadas por createdAt DESC: la más nueva primero
    expect(new Date(items[0].createdAt).getTime()).toBeGreaterThanOrEqual(new Date(items[1].createdAt).getTime());
    // Campos requeridos por AC 1.2
    expect(items[0]).toMatchObject({ name: expect.any(String), status: 'draft' });
    expect(items[0].sentAt).toBeNull();
    expect(items[0].recipientCount).toBeNull();
  });
});

describe('Story 8.5 — POST /api/v1/campaigns/:id/duplicate duplica campaña (AC 2)', () => {
  let tenantId: string;
  let otherTenantId: string;
  let adminToken: string;
  let otherAdminToken: string;
  let campaignId: string;

  const adminEmail = `s85-dup-${Date.now()}@example.com`;
  const otherEmail = `s85-other-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S85 Dup Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S85 Other Tenant', email: otherEmail, password });
    expect(regOther.status).toBe(201);
    otherTenantId = regOther.body.data.tenantId as string;
    const loginOther = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    otherAdminToken = loginOther.body.data.token as string;

    // Crear campaña original
    const createRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña Original', subject: 'Asunto original', body: '<p>Cuerpo original</p>' });
    expect(createRes.status).toBe(201);
    campaignId = createRes.body.data.id as string;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);

    await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [otherTenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [otherTenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [otherTenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [otherTenantId]);
  });

  it('POST /api/v1/campaigns/:id/duplicate crea copia con nombre "Copia de X" y status draft (AC 2)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/duplicate`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(201);
    const copy = res.body.data as { name: string; subject: string; body: string; status: string; sentAt: unknown; recipientCount: unknown; id: string };
    expect(copy.name).toBe('Copia de Campaña Original');
    expect(copy.subject).toBe('Asunto original');
    expect(copy.body).toBe('<p>Cuerpo original</p>');
    expect(copy.status).toBe('draft');
    expect(copy.id).not.toBe(campaignId);
  });

  it('POST /api/v1/campaigns/:id/duplicate — la copia no tiene sentAt ni recipientCount (subtask 1.6)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/duplicate`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(201);
    expect(res.body.data.sentAt).toBeNull();
    expect(res.body.data.recipientCount).toBeNull();
  });

  it('POST /api/v1/campaigns/:id/duplicate de otro tenant retorna 404 (subtask 1.5)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/duplicate`)
      .set('Authorization', `Bearer ${otherAdminToken}`);

    expect(res.status).toBe(404);
  });

  it('POST /api/v1/campaigns/:id/duplicate — la copia no hereda campaign_recipients (subtask 4.3)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/duplicate`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(201);
    const newId = res.body.data.id as string;

    // Verificar en BD que no hay recipients para la copia
    const recipientsCheck = await pool.query(
      'SELECT COUNT(*) FROM campaign_recipients WHERE campaign_id = $1',
      [newId],
    );
    expect(parseInt(recipientsCheck.rows[0]['count'] as string, 10)).toBe(0);
  });
});
