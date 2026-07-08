import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaigns WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM campaign_templates WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unidad: consumptionLevel se calcula correctamente ───────────────────────

describe('consumptionLevel — unit via GET /api/v1/campaigns/recipients', () => {
  let tenantId: string;
  let adminToken: string;
  let clientHighId: string;
  let clientMedId: string;
  let clientLowId: string;

  const superAdminEmail = `recip-unit-sa-${Date.now()}@example.com`;
  const adminEmail      = `recip-unit-adm-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Recipients Unit Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app).post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;

    // Insertar clientes con locality y debt directamente
    const insertClient = async (name: string, locality: string, debt: number) => {
      const r = await pool.query<{ id: string }>(
        `INSERT INTO external_clients (tenant_id, name, rfc, locality, debt)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, name, `RFC${Date.now()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`, locality, debt],
      );
      return r.rows[0]!.id;
    };

    clientHighId  = await insertClient('Cliente Alto', 'CDMX', 0);
    clientMedId   = await insertClient('Cliente Medio', 'CDMX', 0);
    clientLowId   = await insertClient('Cliente Bajo', 'Monterrey', 0);

    // Insertar kanban_cards done en los últimos 90 días para clientHigh (3 tarjetas)
    for (let i = 0; i < 3; i++) {
      await pool.query(
        `INSERT INTO kanban_cards (tenant_id, order_number, status, external_client_id, updated_at)
         VALUES ($1, $2, 'done', $3, NOW() - INTERVAL '1 day')`,
        [tenantId, `ORD-H-${Date.now()}-${i}`, clientHighId],
      );
    }
    // 2 tarjetas para clientMed (nivel medium)
    for (let i = 0; i < 2; i++) {
      await pool.query(
        `INSERT INTO kanban_cards (tenant_id, order_number, status, external_client_id, updated_at)
         VALUES ($1, $2, 'done', $3, NOW() - INTERVAL '1 day')`,
        [tenantId, `ORD-M-${Date.now()}-${i}`, clientMedId],
      );
    }
    // 0 tarjetas para clientLow (nivel low)
  });

  afterAll(() => cleanupTenant(tenantId));

  it('consumptionLevel: high para ≥3 tarjetas done en 90 días', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const highClient = (res.body.data as Array<{ id: string; consumptionLevel: string }>)
      .find((c) => c.id === clientHighId);
    expect(highClient?.consumptionLevel).toBe('high');
  });

  it('consumptionLevel: medium para 1-2 tarjetas done en 90 días', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const medClient = (res.body.data as Array<{ id: string; consumptionLevel: string }>)
      .find((c) => c.id === clientMedId);
    expect(medClient?.consumptionLevel).toBe('medium');
  });

  it('consumptionLevel: low para 0 tarjetas done en 90 días', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const lowClient = (res.body.data as Array<{ id: string; consumptionLevel: string }>)
      .find((c) => c.id === clientLowId);
    expect(lowClient?.consumptionLevel).toBe('low');
  });
});

// ─── Integración: GET /api/v1/campaigns/recipients?zone=X ────────────────────

describe('GET /api/v1/campaigns/recipients — filtro por zona', () => {
  let tenantId: string;
  let adminToken: string;

  const superAdminEmail = `recip-zone-sa-${Date.now()}@example.com`;
  const adminEmail      = `recip-zone-adm-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Zone Filter Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app).post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;

    await pool.query(
      `INSERT INTO external_clients (tenant_id, name, rfc, locality, debt)
       VALUES ($1, 'Cliente CDMX 1', $2, 'CDMX', 0),
              ($1, 'Cliente CDMX 2', $3, 'CDMX', 0),
              ($1, 'Cliente MTY',   $4, 'Monterrey', 0)`,
      [tenantId, `RFC${Date.now()}A`, `RFC${Date.now()}B`, `RFC${Date.now()}C`],
    );
  });

  afterAll(() => cleanupTenant(tenantId));

  it('?zone=CDMX retorna solo clientes de CDMX del tenant activo', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients?zone=CDMX')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const names = (res.body.data as Array<{ name: string; locality: string }>).map((c) => c.name);
    expect(names).toContain('Cliente CDMX 1');
    expect(names).toContain('Cliente CDMX 2');
    expect(names).not.toContain('Cliente MTY');
    expect(res.body.meta.total).toBe(2);
  });

  it('?zone=CDMX&zone=Monterrey retorna clientes de ambas zonas', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients?zone=CDMX&zone=Monterrey')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(3);
  });
});

// ─── Integración: excludeDebt=true filtra clientes con deuda ─────────────────

describe('GET /api/v1/campaigns/recipients — excludeDebt', () => {
  let tenantId: string;
  let adminToken: string;
  let clientWithDebtId: string;

  const superAdminEmail = `recip-debt-sa-${Date.now()}@example.com`;
  const adminEmail      = `recip-debt-adm-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Debt Filter Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app).post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;

    const r1 = await pool.query<{ id: string }>(
      `INSERT INTO external_clients (tenant_id, name, rfc, locality, debt)
       VALUES ($1, 'Sin Deuda', $2, 'CDMX', 0) RETURNING id`,
      [tenantId, `RFC${Date.now()}ND`],
    );
    const r2 = await pool.query<{ id: string }>(
      `INSERT INTO external_clients (tenant_id, name, rfc, locality, debt)
       VALUES ($1, 'Con Deuda', $2, 'CDMX', 1500.00) RETURNING id`,
      [tenantId, `RFC${Date.now()}WD`],
    );
    clientWithDebtId = r2.rows[0]!.id;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('excludeDebt=true excluye clientes con debt > 0', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients?excludeDebt=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const ids = (res.body.data as Array<{ id: string }>).map((c) => c.id);
    expect(ids).not.toContain(clientWithDebtId);
    expect(res.body.meta.total).toBe(1);
  });

  it('sin excludeDebt incluye todos los clientes', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(2);
  });
});

// ─── Integración: GET /api/v1/campaigns/recipients/zones ─────────────────────

describe('GET /api/v1/campaigns/recipients/zones', () => {
  let tenantId: string;
  let adminToken: string;

  const superAdminEmail = `recip-zones-sa-${Date.now()}@example.com`;
  const adminEmail      = `recip-zones-adm-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Zones Endpoint Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;

    await request(app).post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: adminEmail, password, role: 'admin' });
    const admLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = admLogin.body.data.token as string;

    await pool.query(
      `INSERT INTO external_clients (tenant_id, name, rfc, locality, debt)
       VALUES ($1, 'A', $2, 'CDMX', 0),
              ($1, 'B', $3, 'CDMX', 0),
              ($1, 'C', $4, 'GDL', 0)`,
      [tenantId, `RFC${Date.now()}A`, `RFC${Date.now()}B`, `RFC${Date.now()}C`],
    );
  });

  afterAll(() => cleanupTenant(tenantId));

  it('retorna zonas con conteo correcto', async () => {
    const res = await request(app)
      .get('/api/v1/campaigns/recipients/zones')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    const cdmx = (res.body.data as Array<{ zone: string; count: number }>).find((z) => z.zone === 'CDMX');
    const gdl  = (res.body.data as Array<{ zone: string; count: number }>).find((z) => z.zone === 'GDL');
    expect(cdmx?.count).toBe(2);
    expect(gdl?.count).toBe(1);
  });

  it('operativo recibe 403', async () => {
    const opEmail = `recip-zones-op-${Date.now()}@example.com`;
    const saLogin = await request(app).post('/api/v1/auth/login').send({ email: superAdminEmail, password });
    const saToken = saLogin.body.data.token as string;
    await request(app).post('/api/v1/users')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ email: opEmail, password, role: 'operativo' });
    const opLogin = await request(app).post('/api/v1/auth/login').send({ email: opEmail, password });
    const opToken = opLogin.body.data.token as string;

    const res = await request(app)
      .get('/api/v1/campaigns/recipients/zones')
      .set('Authorization', `Bearer ${opToken}`);
    expect(res.status).toBe(403);
  });
});
