import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import pg from 'pg';

// Mock Redis publish to avoid real Redis connection
vi.mock('../src/config/redis.js', () => ({
  redis: {
    publish: vi.fn().mockResolvedValue(1),
    on: vi.fn(),
  },
}));

// Mock sse.service subscriber
vi.mock('../src/services/sse.service.js', () => ({
  sseService: {
    addClient: vi.fn().mockResolvedValue(() => { /* noop */ }),
  },
}));

// Mock campaign-queue.service to capture enqueued jobs
vi.mock('../src/services/campaign-queue.service.js', () => ({
  campaignQueueService: {
    enqueueCampaignSend: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock email-queue.service
vi.mock('../src/services/email-queue.service.js', () => ({
  emailQueueService: {
    enqueueEmail: vi.fn().mockResolvedValue(undefined),
  },
}));

import { app } from '../src/app.js';
import { campaignQueueService } from '../src/services/campaign-queue.service.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM campaign_recipients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('Story 8.4 — POST /api/v1/campaigns/:id/send', () => {
  let adminToken: string;
  let tenantId: string;
  let campaignId: string;
  let clientId: string;

  const adminEmail = `s84-admin-${Date.now()}@example.com`;
  const clientEmail = `s84-client-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // Register tenant
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S84 Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    // Login
    const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = login.body.data.token as string;

    // Create external client with email
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Campaña', rfc: 'CAMP010101AA1', email: clientEmail });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;

    // Create campaign
    const campaignRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Campaña Julio', subject: 'Ofertas de julio', body: '<p>Hola!</p>' });
    expect(campaignRes.status).toBe(201);
    campaignId = campaignRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  // ─── Task 1.4: campaña sin asunto retorna 400 ─────────────────────────────────

  it('POST /send sin recipientIds retorna 400', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /send con array vacío de recipientIds retorna 400', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientIds: [] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /send campaña de otro tenant retorna 404', async () => {
    const otherEmail = `s84-other-${Date.now()}@example.com`;
    const regOther = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'S84 Other', email: otherEmail, password });
    const otherLogin = await request(app).post('/api/v1/auth/login').send({ email: otherEmail, password });
    const otherToken = otherLogin.body.data.token as string;
    const otherTenantId = regOther.body.data.tenantId as string;

    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ recipientIds: [clientId] });

    expect(res.status).toBe(404);

    // Cleanup other tenant
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [otherTenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [otherTenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [otherTenantId]);
  });

  // ─── Task 1.5: campaña válida retorna 202 y el job queda en la cola ───────────

  it('POST /send válido retorna 202 y encola job', async () => {
    const enqueueMock = vi.mocked(campaignQueueService.enqueueCampaignSend);
    enqueueMock.mockClear();

    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientIds: [clientId] });

    expect(res.status).toBe(202);
    expect(res.body.data).toMatchObject({
      campaignId,
      status: 'sending',
    });

    // Verify job was enqueued
    expect(enqueueMock).toHaveBeenCalledOnce();
    const [payload] = enqueueMock.mock.calls[0] as [{ tenantId: string; campaignId: string }];
    expect(payload.tenantId).toBe(tenantId);
    expect(payload.campaignId).toBe(campaignId);
  });

  it('POST /send persiste recipients en campaign_recipients', async () => {
    const dbRes = await pool.query(
      'SELECT * FROM campaign_recipients WHERE campaign_id = $1',
      [campaignId],
    );
    expect(dbRes.rows.length).toBeGreaterThan(0);
    const row = dbRes.rows[0] as { external_client_id: string; email: string };
    expect(row.external_client_id).toBe(clientId);
    expect(row.email).toBe(clientEmail);
  });

  it('POST /send segunda vez retorna 409 (campaña ya no está en draft)', async () => {
    const res = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientIds: [clientId] });

    expect(res.status).toBe(409);
  });

  it('GET /api/v1/campaigns/:id incluye recipientCount y sentAt en respuesta', async () => {
    const res = await request(app)
      .get(`/api/v1/campaigns/${campaignId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('recipientCount');
    expect(res.body.data).toHaveProperty('sentAt');
  });
});
