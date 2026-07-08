import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import pg from 'pg';

// Mock nodemailer before importing app so the service uses the mock
vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(),
  },
}));

import nodemailer from 'nodemailer';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('IMAP Settings — GET /api/v1/settings/imap', () => {
  let superAdminToken: string;
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const superAdminEmail = `imap-sa-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'IMAP Test Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password });
    superAdminToken = loginRes.body.data.token as string;

    const adminEmail = `imap-admin-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    const opEmail = `imap-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app).get('/api/v1/settings/imap');
    expect(res.status).toBe(401);
  });

  it('retorna 403 con rol admin', async () => {
    const res = await request(app)
      .get('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
  });

  it('retorna 403 con rol operativo', async () => {
    const res = await request(app)
      .get('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${operativoToken}`);
    expect(res.status).toBe(403);
  });

  it('retorna 200 con { configured: false } cuando no hay IMAP configurado', async () => {
    const res = await request(app)
      .get('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ configured: false });
  });
});

describe('IMAP Settings — PUT /api/v1/settings/imap', () => {
  let superAdminToken: string;
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const superAdminEmail = `imap-put-sa-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  const validConfig = {
    host: 'smtp.example.com',
    port: 587,
    user: 'user@example.com',
    password: 'testpassword',
    tls: false,
  };

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'IMAP PUT Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password });
    superAdminToken = loginRes.body.data.token as string;

    const adminEmail = `imap-put-admin-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    const opEmail = `imap-put-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });
    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app)
      .put('/api/v1/settings/imap')
      .send(validConfig);
    expect(res.status).toBe(401);
  });

  it('retorna 403 con rol admin', async () => {
    const res = await request(app)
      .put('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(validConfig);
    expect(res.status).toBe(403);
  });

  it('retorna 403 con rol operativo', async () => {
    const res = await request(app)
      .put('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send(validConfig);
    expect(res.status).toBe(403);
  });

  it('retorna 400 con body inválido (host faltante)', async () => {
    const res = await request(app)
      .put('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ port: 587, user: 'u@example.com', password: 'pass', tls: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('retorna 422 cuando nodemailer falla (credenciales inválidas)', async () => {
    const mockVerify = vi.fn().mockRejectedValue(new Error('Connection refused: invalid credentials'));
    vi.mocked(nodemailer.createTransport).mockReturnValue({
      verify: mockVerify,
      sendMail: vi.fn(),
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const res = await request(app)
      .put('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(validConfig);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SMTP_ERROR');
    expect(res.body.error.message).toContain('Connection refused');
  });

  it('retorna 200 y guarda config cuando nodemailer tiene éxito', async () => {
    const mockVerify = vi.fn().mockResolvedValue(true);
    const mockSendMail = vi.fn().mockResolvedValue({ messageId: 'test-id' });
    vi.mocked(nodemailer.createTransport).mockReturnValue({
      verify: mockVerify,
      sendMail: mockSendMail,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const res = await request(app)
      .put('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(validConfig);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ success: true });

    // Verify GET now returns configured: true with public fields
    const getRes = await request(app)
      .get('/api/v1/settings/imap')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.data.configured).toBe(true);
    expect(getRes.body.data.host).toBe(validConfig.host);
    expect(getRes.body.data.port).toBe(validConfig.port);
    expect(getRes.body.data.user).toBe(validConfig.user);
    expect(getRes.body.data.tls).toBe(validConfig.tls);
    expect(getRes.body.data).not.toHaveProperty('password');
  });
});
