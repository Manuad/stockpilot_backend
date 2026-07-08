import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import pg from 'pg';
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

describe('POST /api/v1/auth/register', () => {
  it('crea tenant y usuario super_admin, retorna 201', async () => {
    const email = `test-${Date.now()}@example.com`;
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Empresa Test', email, password: 'Password123' });

    expect(res.status).toBe(201);
    expect(res.body.data).toHaveProperty('userId');
    expect(res.body.data).toHaveProperty('tenantId');

    await cleanupTenant(res.body.data.tenantId as string);
  });

  it('retorna 400 si el payload es inválido (password corta)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'X', email: 'bad', password: '123' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/v1/auth/login', () => {
  let tenantId: string;
  const email = `login-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  it('setup: registra un tenant para los tests de login', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Login Tenant', email, password });
    expect(res.status).toBe(201);
    tenantId = res.body.data.tenantId as string;
  });

  it('retorna 200 con JWT válido en credenciales correctas', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password });

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('token');

    const decoded = jwt.decode(res.body.data.token as string) as Record<string, unknown>;
    expect(decoded).toHaveProperty('userId');
    expect(decoded).toHaveProperty('tenantId');
    expect(decoded['role']).toBe('super_admin');
  });

  it('retorna 401 con mensaje genérico si la contraseña es incorrecta', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('retorna 401 con mismo mensaje genérico si el email no existe', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'noexiste@example.com', password: 'cualquiera' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    // Mismo mensaje — no revela si el email existe
    const resWrongPass = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrongpassword' });
    expect(res.body.error.message).toBe(resWrongPass.body.error.message);
  });

  afterAll(async () => {
    if (tenantId) await cleanupTenant(tenantId);
  });
});

describe('GET /api/v1/auth/me', () => {
  let tenantId: string;
  let token: string;
  const email = `me-${Date.now()}@example.com`;

  it('setup: registra y logea para obtener JWT', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Me Tenant', email, password: 'Password123' });
    expect(reg.status).toBe(201);
    tenantId = reg.body.data.tenantId as string;

    const log = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123' });
    expect(log.status).toBe(200);
    token = log.body.data.token as string;
  });

  it('retorna 200 con payload del usuario autenticado', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('userId');
    expect(res.body.data).toHaveProperty('tenantId', tenantId);
    expect(res.body.data).toHaveProperty('role', 'super_admin');
  });

  it('retorna 401 sin header Authorization', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('retorna 401 con token inválido', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer token.invalido.aqui');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  afterAll(async () => {
    if (tenantId) await cleanupTenant(tenantId);
  });
});
