import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';
import { hashToken } from '../src/services/token.service.js';
import { createHash } from 'crypto';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unidad: hashToken ────────────────────────────────────────────────────────

describe('hashToken — unit', () => {
  it('produce hash SHA-256 en hexadecimal', () => {
    const plain = 'test-value-123';
    const expected = createHash('sha256').update(plain).digest('hex');
    expect(hashToken(plain)).toBe(expected);
  });

  it('hashes distintos para valores distintos', () => {
    expect(hashToken('abc')).not.toBe(hashToken('xyz'));
  });

  it('no expone el valor original en el hash', () => {
    const plain = 'super-secret-uuid';
    expect(hashToken(plain)).not.toContain(plain);
  });

  it('hash tiene longitud 64 (SHA-256 hex)', () => {
    expect(hashToken('cualquier-valor')).toHaveLength(64);
  });
});

// ─── Integración: endpoints de tokens ─────────────────────────────────────────

describe('Token API — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;
  let clientId: string;
  let tokenId: string;

  const adminEmail = `token-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Token Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `token-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Token Test', rfc: 'CTT010101AAA' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('genera token y retorna 201 con valor en texto plano una sola vez', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(201);
    expect(res.body.data).toHaveProperty('token');
    expect(typeof res.body.data.token).toBe('string');
    expect(res.body.data.token.length).toBeGreaterThan(0);
    expect(res.body.data.status).toBe('active');
    tokenId = res.body.data.id as string;

    // El hash no debe aparecer en la respuesta
    const dbRes = await pool.query('SELECT token_hash FROM api_tokens WHERE id = $1', [tokenId]);
    const storedHash = dbRes.rows[0]?.['token_hash'] as string;
    expect(res.body.data.token).not.toBe(storedHash);
  });

  it('el token en texto plano hace match con el hash almacenado', async () => {
    const genRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);

    const plainToken = genRes.body.data.token as string;
    const newTokenId = genRes.body.data.id as string;

    const dbRes = await pool.query('SELECT token_hash FROM api_tokens WHERE id = $1', [newTokenId]);
    const storedHash = dbRes.rows[0]?.['token_hash'] as string;
    expect(hashToken(plainToken)).toBe(storedHash);
  });

  it('GET /clients/:id/tokens no expone token_hash ni texto plano', async () => {
    const res = await request(app)
      .get(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    for (const t of res.body.data as Record<string, unknown>[]) {
      expect(t).not.toHaveProperty('tokenHash');
      expect(t).not.toHaveProperty('token_hash');
      expect(t).not.toHaveProperty('token');
    }
  });

  it('pausa un token activo con PATCH status=paused', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/tokens/${tokenId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'paused' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('paused');
  });

  it('reactiva un token pausado con PATCH status=active', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/tokens/${tokenId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');
  });

  it('revoca un token activo con PATCH status=revoked y guarda revoked_at', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/tokens/${tokenId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'revoked' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('revoked');

    const dbRes = await pool.query('SELECT revoked_at FROM api_tokens WHERE id = $1', [tokenId]);
    expect(dbRes.rows[0]?.['revoked_at']).not.toBeNull();
  });

  it('no permite reactivar un token revocado', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/tokens/${tokenId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TOKEN_NOT_PAUSED');
  });

  it('registra audit_log para api_token_created, api_token_paused y api_token_revoked', async () => {
    const actions = ['api_token_created', 'api_token_paused', 'api_token_reactivated', 'api_token_revoked'];
    const auditRes = await pool.query(
      `SELECT action FROM audit_log WHERE tenant_id = $1 AND action = ANY($2::text[])`,
      [tenantId, actions],
    );
    const found = auditRes.rows.map((r: Record<string, unknown>) => r['action'] as string);
    expect(found).toContain('api_token_created');
    expect(found).toContain('api_token_paused');
    expect(found).toContain('api_token_revoked');
  });

  it('retorna 403 para rol operativo en POST /tokens', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${operativoToken}`);

    expect(res.status).toBe(403);
  });

  it('retorna 403 para rol operativo en PATCH /tokens/:id', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/tokens/${tokenId}`)
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ status: 'paused' });

    expect(res.status).toBe(403);
  });

  it('aislamiento multi-tenant: otro tenant no puede acceder al cliente', async () => {
    const email2 = `token-tenant2-${Date.now()}@example.com`;
    const regRes2 = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Otro Tenant Tokens', email: email2, password });
    const tenantId2 = regRes2.body.data.tenantId as string;
    const loginRes2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email2, password });
    const token2 = loginRes2.body.data.token as string;

    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${token2}`);

    expect(res.status).toBe(404);

    await cleanupTenant(tenantId2);
  });
});
