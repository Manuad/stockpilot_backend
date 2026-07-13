import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import pg from 'pg';

vi.mock('../src/config/redis.js', () => ({
  redis: {
    publish: vi.fn().mockResolvedValue(1),
    on: vi.fn(),
  },
}));

vi.mock('../src/services/sse.service.js', () => ({
  sseService: {
    addClient: vi.fn().mockResolvedValue(() => { /* noop */ }),
  },
}));

vi.mock('../src/services/campaign-queue.service.js', () => ({
  campaignQueueService: {
    enqueueCampaignSend: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../src/services/email-queue.service.js', () => ({
  emailQueueService: {
    enqueueEmail: vi.fn().mockResolvedValue(undefined),
  },
}));

import { app } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('POST /api/v1/campaigns/images — URL absoluta (AC-1)', () => {
  let token: string;
  let tenantId: string;
  const email = `img-test-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  // Minimal valid PNG (1x1 pixel)
  const pngPath = path.resolve(__dirname, 'fixtures', 'test-image.png');

  beforeAll(async () => {
    // Create minimal PNG fixture if it doesn't exist
    const fixturesDir = path.resolve(__dirname, 'fixtures');
    if (!fs.existsSync(fixturesDir)) {
      fs.mkdirSync(fixturesDir, { recursive: true });
    }
    if (!fs.existsSync(pngPath)) {
      // Minimal 1x1 pixel transparent PNG (89 bytes)
      const minimalPng = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
        '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
        'hex',
      );
      fs.writeFileSync(pngPath, minimalPng);
    }

    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Image Test Tenant', email, password });
    expect(reg.status).toBe(201);
    tenantId = reg.body.data.tenantId as string;

    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    token = login.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
    if (fs.existsSync(pngPath)) {
      fs.unlinkSync(pngPath);
    }
  });

  it('devuelve URL que comienza con http (URL absoluta)', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${token}`)
      .attach('image', pngPath);

    expect(res.status).toBe(201);
    expect(res.body.data.url).toMatch(/^http/);
  });

  it('la URL contiene /uploads/campaigns/', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${token}`)
      .attach('image', pngPath);

    expect(res.status).toBe(201);
    expect(res.body.data.url).toContain('/uploads/campaigns/');
  });

  it('rechaza archivos no permitidos con 400', async () => {
    const txtPath = path.resolve(__dirname, 'fixtures', 'test-file.txt');
    fs.writeFileSync(txtPath, 'not an image');

    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${token}`)
      .attach('image', txtPath);

    fs.unlinkSync(txtPath);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_ERROR');
  });

  it('rechaza request sin archivo con 400', async () => {
    const res = await request(app)
      .post('/api/v1/campaigns/images')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_ERROR');
  });
});
