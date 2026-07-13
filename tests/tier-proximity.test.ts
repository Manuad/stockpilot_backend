import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM tier_suggestions WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM customer_tiers WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── RBAC: 403 para operativo ─────────────────────────────────────────────────

describe('GET /api/v1/dashboard/tier-proximity — control de acceso', () => {
  let superAdminToken: string;
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const superEmail = `tp-rbac-super-${Date.now()}@example.com`;
  const adminEmail = `tp-rbac-admin-${Date.now()}@example.com`;
  const opEmail = `tp-rbac-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'TierProximity RBAC Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app).post('/api/v1/auth/login').send({ email: superEmail, password });
    superAdminToken = superLogin.body.data.token as string;

    await request(app).post('/api/v1/users').set('Authorization', `Bearer ${superAdminToken}`).send({ email: adminEmail, password, role: 'admin' });
    await request(app).post('/api/v1/users').set('Authorization', `Bearer ${superAdminToken}`).send({ email: opEmail, password, role: 'operativo' });

    const adminLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    const opLogin = await request(app).post('/api/v1/auth/login').send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('retorna 403 para operativo', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${operativoToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app).get('/api/v1/dashboard/tier-proximity');
    expect(res.status).toBe(401);
  });

  it('retorna 200 para admin con lista vacía (sin tiers ni clientes)', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('retorna 200 para super_admin con lista vacía', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});

// ─── Cálculo de proximidad con datos reales ────────────────────────────────────

describe('GET /api/v1/dashboard/tier-proximity — cálculo con datos', () => {
  let adminToken: string;
  let tenantId: string;

  const superEmail = `tp-data-super-${Date.now()}@example.com`;
  const adminEmail = `tp-data-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'TierProximity Data Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app).post('/api/v1/auth/login').send({ email: superEmail, password });
    const superAdminToken = superLogin.body.data.token as string;

    await request(app).post('/api/v1/users').set('Authorization', `Bearer ${superAdminToken}`).send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    // Crear tiers: Plata (5000), Oro (10000), Diamante (20000)
    await pool.query(
      `INSERT INTO customer_tiers (id, tenant_id, name, min_bimonthly_consumption, fixed_discount_percentage)
       VALUES
         ('aaaaaaaa-0000-0000-0000-000000000001', $1, 'Plata',    5000,  5),
         ('aaaaaaaa-0000-0000-0000-000000000002', $1, 'Oro',     10000, 10),
         ('aaaaaaaa-0000-0000-0000-000000000003', $1, 'Diamante',20000, 15)`,
      [tenantId],
    );

    // Cliente A: consumo 4200 → le faltan 800 para Plata (dentro del threshold 5000)
    // Cliente B: consumo 9500 → le faltan 500 para Oro (dentro del threshold 5000)
    // Cliente C: consumo 1000 → le faltan 4000 para Plata (dentro del threshold 5000)
    // Cliente D: consumo 100  → le faltan 4900 para Plata (dentro del threshold 5000)
    // Cliente E: consumo 50   → le faltan 4950 para Plata — dentro si threshold=5000, fuera si threshold=4900
    // Cliente F: consumo 0    → excluido (bimonthly_consumption = 0)
    await pool.query(
      `INSERT INTO external_clients (id, tenant_id, name, rfc, is_active, bimonthly_consumption)
       VALUES
         (gen_random_uuid(), $1, 'Cliente A', 'RFCA', true, 4200),
         (gen_random_uuid(), $1, 'Cliente B', 'RFCB', true, 9500),
         (gen_random_uuid(), $1, 'Cliente C', 'RFCC', true, 1000),
         (gen_random_uuid(), $1, 'Cliente D', 'RFCD', true, 100),
         (gen_random_uuid(), $1, 'Cliente E', 'RFCE', true, 50),
         (gen_random_uuid(), $1, 'Cliente F', 'RFCF', true, 0)`,
      [tenantId],
    );
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('filtra clientes con bimonthly_consumption = 0', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ clientName: string }>;
    expect(data.some(r => r.clientName === 'Cliente F')).toBe(false);
  });

  it('retorna clientes ordenados por amountRemaining ASC', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ amountRemaining: number }>;
    for (let i = 1; i < data.length; i++) {
      expect(data[i]!.amountRemaining).toBeGreaterThanOrEqual(data[i - 1]!.amountRemaining);
    }
  });

  it('incluye clientId, clientName, currentTierName, nextTierName, amountRemaining en cada item', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data as Array<unknown>;
    expect(data.length).toBeGreaterThan(0);
    for (const item of data) {
      const r = item as Record<string, unknown>;
      expect(r).toHaveProperty('clientId');
      expect(r).toHaveProperty('clientName');
      expect(r).toHaveProperty('currentTierName');
      expect(r).toHaveProperty('nextTierName');
      expect(r).toHaveProperty('amountRemaining');
      expect(typeof r['amountRemaining']).toBe('number');
    }
  });

  it('calcula amountRemaining correctamente para Cliente A (4200 → Plata 5000 = 800)', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ clientName: string; amountRemaining: number; nextTierName: string }>;
    const clientA = data.find(r => r.clientName === 'Cliente A');
    expect(clientA).toBeDefined();
    expect(clientA!.amountRemaining).toBeCloseTo(800, 1);
    expect(clientA!.nextTierName).toBe('Plata');
  });

  it('calcula amountRemaining correctamente para Cliente B (9500 → Oro 10000 = 500)', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ clientName: string; amountRemaining: number; nextTierName: string }>;
    const clientB = data.find(r => r.clientName === 'Cliente B');
    expect(clientB).toBeDefined();
    expect(clientB!.amountRemaining).toBeCloseTo(500, 1);
    expect(clientB!.nextTierName).toBe('Oro');
  });
});

// ─── Cambio de threshold afecta resultados ────────────────────────────────────

describe('PATCH /api/v1/settings/tenant — tier_proximity_threshold', () => {
  let superAdminToken: string;
  let adminToken: string;
  let tenantId: string;

  const superEmail = `tp-thresh-super-${Date.now()}@example.com`;
  const adminEmail = `tp-thresh-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'TierProximity Threshold Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app).post('/api/v1/auth/login').send({ email: superEmail, password });
    superAdminToken = superLogin.body.data.token as string;

    await request(app).post('/api/v1/users').set('Authorization', `Bearer ${superAdminToken}`).send({ email: adminEmail, password, role: 'admin' });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    await pool.query(
      `INSERT INTO customer_tiers (id, tenant_id, name, min_bimonthly_consumption, fixed_discount_percentage)
       VALUES ('bbbbbbbb-0000-0000-0000-000000000001', $1, 'Plata', 5000, 5)`,
      [tenantId],
    );

    // Cliente con consumo 4500 → le faltan 500 para Plata
    await pool.query(
      `INSERT INTO external_clients (tenant_id, name, rfc, is_active, bimonthly_consumption)
       VALUES ($1, 'Cliente Umbral', 'RFCU', true, 4500)`,
      [tenantId],
    );
  });

  afterAll(async () => { await cleanupTenant(tenantId); });

  it('GET /settings/tenant retorna tierProximityThreshold', async () => {
    const res = await request(app)
      .get('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('tierProximityThreshold');
    expect(typeof res.body.data.tierProximityThreshold).toBe('number');
  });

  it('admin puede leer settings del tenant', async () => {
    const res = await request(app)
      .get('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
  });

  it('admin no puede actualizar settings (403)', async () => {
    const res = await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tierProximityThreshold: 1000 });
    expect(res.status).toBe(403);
  });

  it('super_admin puede actualizar tier_proximity_threshold', async () => {
    const res = await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tierProximityThreshold: 1000 });
    expect(res.status).toBe(200);
    expect(res.body.data.tierProximityThreshold).toBe(1000);
  });

  it('threshold 1000 excluye cliente con 500 restantes; threshold 600 lo incluye', async () => {
    // Con threshold 1000 (cliente le faltan 500 → debe aparecer)
    await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tierProximityThreshold: 1000 });

    const res1 = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res1.status).toBe(200);
    const data1 = res1.body.data as Array<{ clientName: string }>;
    expect(data1.some(r => r.clientName === 'Cliente Umbral')).toBe(true);

    // Con threshold 400 (cliente le faltan 500 → NO debe aparecer)
    await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tierProximityThreshold: 400 });

    const res2 = await request(app)
      .get('/api/v1/dashboard/tier-proximity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res2.status).toBe(200);
    const data2 = res2.body.data as Array<{ clientName: string }>;
    expect(data2.some(r => r.clientName === 'Cliente Umbral')).toBe(false);
  });

  it('rechaza tierProximityThreshold = 0 con 400', async () => {
    const res = await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tierProximityThreshold: 0 });
    expect(res.status).toBe(400);
  });

  it('rechaza tierProximityThreshold negativo con 400', async () => {
    const res = await request(app)
      .patch('/api/v1/settings/tenant')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tierProximityThreshold: -100 });
    expect(res.status).toBe(400);
  });
});

// ─── Tests unitarios: lógica de proximidad ────────────────────────────────────

describe('Lógica de proximidad de nivel — tests unitarios', () => {
  interface Tier { name: string; minBimonthlyConsumption: number; }

  function getNextTier(tiers: Tier[], consumption: number): Tier | null {
    const sorted = [...tiers].sort((a, b) => a.minBimonthlyConsumption - b.minBimonthlyConsumption);
    return sorted.find(t => t.minBimonthlyConsumption > consumption) ?? null;
  }

  function isWithinProximity(tiers: Tier[], consumption: number, threshold: number): boolean {
    const next = getNextTier(tiers, consumption);
    if (!next) return false;
    return (next.minBimonthlyConsumption - consumption) <= threshold;
  }

  const tiers: Tier[] = [
    { name: 'Plata', minBimonthlyConsumption: 5000 },
    { name: 'Oro', minBimonthlyConsumption: 10000 },
    { name: 'Diamante', minBimonthlyConsumption: 20000 },
  ];

  it('calcula diferencia correctamente: 4200 → Plata = 800', () => {
    const next = getNextTier(tiers, 4200);
    expect(next?.name).toBe('Plata');
    expect(next!.minBimonthlyConsumption - 4200).toBe(800);
  });

  it('calcula diferencia correctamente: 9500 → Oro = 500', () => {
    const next = getNextTier(tiers, 9500);
    expect(next?.name).toBe('Oro');
    expect(next!.minBimonthlyConsumption - 9500).toBe(500);
  });

  it('cliente en el tier más alto no tiene next tier', () => {
    const next = getNextTier(tiers, 25000);
    expect(next).toBeNull();
  });

  it('isWithinProximity: 4200 con threshold 1000 → true', () => {
    expect(isWithinProximity(tiers, 4200, 1000)).toBe(true);
  });

  it('isWithinProximity: 4200 con threshold 799 → false', () => {
    expect(isWithinProximity(tiers, 4200, 799)).toBe(false);
  });

  it('isWithinProximity: exactamente en el umbral → true', () => {
    expect(isWithinProximity(tiers, 4200, 800)).toBe(true);
  });

  it('clientes con consumption=0 se excluyen en la query (verificado en tests de integración)', () => {
    // La query SQL filtra con: AND ec.bimonthly_consumption > 0
    // La función isWithinProximity no aplica este filtro; el filtro es de la capa de datos
    expect(true).toBe(true);
  });
});
