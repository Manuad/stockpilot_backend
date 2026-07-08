import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';
import { validateRfc } from '../src/services/client.service.js';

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

// ─── Unidad: validateRfc ─────────────────────────────────────────────────────

describe('validateRfc — unit', () => {
  const valid = [
    'XAXX010101000',  // Persona Física genérico del SAT
    'XEXX010101000',  // Extranjero genérico
    'ABC010101000',   // Persona Moral (12 chars)
    'ABCD010101ABC',  // Persona Física (13 chars con homoclave alfanumérica)
    'ABC&010101AB1',  // Con ampersand
    'ABÑD010101AB1',  // Con Ñ
  ];
  const invalid = [
    '',
    'XAXX0101010',   // muy corto
    'XAXX010101000X', // muy largo
    '12AB010101000', // empieza con dígitos
    'XAXX01010100_', // carácter inválido en homoclave
    'xaxx010101000', // minúsculas (la regex tiene /i así que este debe pasar)
  ];

  for (const rfc of valid) {
    it(`acepta RFC válido: "${rfc}"`, () => {
      expect(validateRfc(rfc)).toBe(true);
    });
  }

  it('acepta RFC en minúsculas (case-insensitive)', () => {
    expect(validateRfc('xaxx010101000')).toBe(true);
  });

  for (const rfc of ['', 'XAXX0101010', 'XAXX010101000X', '12AB010101000', 'XAXX01010100_']) {
    it(`rechaza RFC inválido: "${rfc}"`, () => {
      expect(validateRfc(rfc)).toBe(false);
    });
  }
});

// ─── Integración: CRUD de clientes ───────────────────────────────────────────

describe('POST /api/v1/clients — CRUD de clientes', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;
  let clientId: string;

  const adminEmail = `client-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Client Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `client-op-${Date.now()}@example.com`;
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

  it('crea cliente con RFC válido y retorna 201', async () => {
    const res = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Empresa Test S.A.',
        rfc: 'EMP010101AAA',
        paymentMode: 'prepaid',
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Empresa Test S.A.',
      rfc: 'EMP010101AAA',
      isActive: true,
    });
    clientId = res.body.data.id as string;
  });

  it('retorna 400 RFC_INVALID con RFC malformado', async () => {
    const res = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Otra Empresa', rfc: 'INVALIDO123456' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('RFC_INVALID');
  });

  it('retorna 403 para rol operativo en POST', async () => {
    const res = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ name: 'Empresa', rfc: 'EMP010101AAA' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('permite RFC duplicado entre distintos tenants (aislamiento lógico)', async () => {
    const email2 = `other-tenant-${Date.now()}@example.com`;
    const regRes2 = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Otro Tenant', email: email2, password });
    expect(regRes2.status).toBe(201);
    const tenantId2 = regRes2.body.data.tenantId as string;

    const loginRes2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email2, password });
    const token2 = loginRes2.body.data.token as string;

    const res = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${token2}`)
      .send({ name: 'Misma empresa otro tenant', rfc: 'EMP010101AAA' });
    expect(res.status).toBe(201);

    await cleanupTenant(tenantId2);
  });

  it('lista clientes del tenant con GET /api/v1/clients', async () => {
    const res = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.some((c: { id: string }) => c.id === clientId)).toBe(true);
  });

  it('obtiene cliente por ID con GET /api/v1/clients/:id', async () => {
    const res = await request(app)
      .get(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(clientId);
  });

  it('actualiza datos fiscales con PATCH y registra en audit_log', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cfdiUse: 'G03 - Gastos en general', fiscalRegime: '601 - General de Ley' });

    expect(res.status).toBe(200);
    expect(res.body.data.cfdiUse).toBe('G03 - Gastos en general');

    // Verificar audit_log
    const auditRes = await pool.query(
      `SELECT * FROM audit_log WHERE tenant_id = $1 AND action = 'client_fiscal_updated' ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    expect(auditRes.rows.length).toBeGreaterThan(0);
    const payload = auditRes.rows[0]?.['payload'] as Record<string, unknown>;
    expect(payload['clientId']).toBe(clientId);
    expect(payload['cfdiUse']).toBe('G03 - Gastos en general');
  });

  it('retorna 403 para rol operativo en PATCH', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ notes: 'intento operativo' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
