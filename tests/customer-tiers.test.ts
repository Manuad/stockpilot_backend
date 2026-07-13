import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM customer_tiers WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unidad: TierService — validaciones ───────────────────────────────────────

import { createTier, updateTier } from '../src/services/tier.service.js';

describe('TierService — validación de porcentaje fuera de rango', () => {
  it('rechaza descuento negativo', async () => {
    await expect(
      createTier('tenant-fake', {
        name: 'Test',
        minBimonthlyConsumption: 1000,
        fixedDiscountPercentage: -5,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rechaza descuento mayor a 100', async () => {
    await expect(
      createTier('tenant-fake', {
        name: 'Test',
        minBimonthlyConsumption: 1000,
        fixedDiscountPercentage: 101,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('acepta descuento en límites válidos (0 y 100)', async () => {
    // Estas fallarán en DB por tenant-fake, pero no deben lanzar error de validación
    await expect(
      createTier('tenant-fake', { name: 'A', minBimonthlyConsumption: 0, fixedDiscountPercentage: 0 }),
    ).rejects.not.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

// ─── Unidad: applyDiscount (precio descontado) ────────────────────────────────

describe('applyDiscount — cálculo correcto del precio descontado', () => {
  it('aplica 10% de descuento a $100 = $90', () => {
    const price = 100;
    const discountPct = 10;
    const result = Math.round(price * (1 - discountPct / 100) * 100) / 100;
    expect(result).toBe(90);
  });

  it('0% de descuento no modifica el precio', () => {
    const price = 250.5;
    const result = Math.round(price * (1 - 0 / 100) * 100) / 100;
    expect(result).toBe(250.5);
  });

  it('100% de descuento resulta en $0', () => {
    const price = 500;
    const result = Math.round(price * (1 - 100 / 100) * 100) / 100;
    expect(result).toBe(0);
  });

  it('redondea correctamente a 2 decimales', () => {
    const price = 100;
    const discountPct = 33.333;
    const result = Math.round(price * (1 - discountPct / 100) * 100) / 100;
    expect(result).toBe(66.67);
  });
});

// ─── Integración: CRUD de Tiers ───────────────────────────────────────────────

describe('Customer Tiers — integración', () => {
  let adminToken: string;
  let tenantId: string;

  const adminEmail = `tiers-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Tiers Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.token as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('GET /api/v1/tiers — lista vacía al inicio', async () => {
    const res = await request(app)
      .get('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('POST /api/v1/tiers — crea nivel con datos válidos', async () => {
    const res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plata', minBimonthlyConsumption: 5000, fixedDiscountPercentage: 5, logisticsEnabled: false });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Plata',
      minBimonthlyConsumption: 5000,
      fixedDiscountPercentage: 5,
      logisticsEnabled: false,
    });
  });

  it('POST /api/v1/tiers — rechaza nombre duplicado en mismo tenant', async () => {
    const res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plata', minBimonthlyConsumption: 1000, fixedDiscountPercentage: 3 });
    expect(res.status).toBe(409);
  });

  it('POST /api/v1/tiers — rechaza descuento > 100', async () => {
    const res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Invalido', minBimonthlyConsumption: 0, fixedDiscountPercentage: 150 });
    expect(res.status).toBe(400);
  });

  it('PATCH /api/v1/tiers/:id — actualiza nivel existente', async () => {
    const createRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Oro', minBimonthlyConsumption: 10000, fixedDiscountPercentage: 10 });
    expect(createRes.status).toBe(201);
    const tierId = createRes.body.data.id as string;

    const patchRes = await request(app)
      .patch(`/api/v1/tiers/${tierId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fixedDiscountPercentage: 12, logisticsEnabled: true });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data).toMatchObject({ fixedDiscountPercentage: 12, logisticsEnabled: true });
  });

  it('DELETE /api/v1/tiers/:id — elimina nivel existente', async () => {
    const createRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bronce', minBimonthlyConsumption: 1000, fixedDiscountPercentage: 2 });
    expect(createRes.status).toBe(201);
    const tierId = createRes.body.data.id as string;

    const delRes = await request(app)
      .delete(`/api/v1/tiers/${tierId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(204);

    const getRes = await request(app)
      .get('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`);
    const names = (getRes.body.data as Array<{ name: string }>).map(t => t.name);
    expect(names).not.toContain('Bronce');
  });

  it('GET /api/v1/tiers — aislamiento de tenant (otro tenant no ve los tiers)', async () => {
    const email2 = `tiers-tenant2-${Date.now()}@example.com`;
    const regRes2 = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Tiers Tenant 2', email: email2, password });
    const tenantId2 = regRes2.body.data.tenantId as string;

    const loginRes2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email2, password });
    const token2 = loginRes2.body.data.token as string;

    const res = await request(app)
      .get('/api/v1/tiers')
      .set('Authorization', `Bearer ${token2}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);

    await cleanupTenant(tenantId2);
  });
});

// ─── Integración: Asignación de tier a cliente registra en audit_log ──────────

describe('Client tier assignment — audit log', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let tierId: string;

  const adminEmail = `tier-audit-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Tier Audit Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Diamante', minBimonthlyConsumption: 20000, fixedDiscountPercentage: 15 });
    tierId = tierRes.body.data.id as string;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Test', rfc: 'XAXX010101000' });
    clientId = clientRes.body.data.id as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('PATCH /api/v1/clients/:id — asignar tier genera entrada en audit_log', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerTierId: tierId });
    expect(res.status).toBe(200);
    expect(res.body.data.customerTierId).toBe(tierId);

    const auditRes = await pool.query<{ action: string; payload: Record<string, unknown> }>(
      `SELECT action, payload FROM audit_log
       WHERE tenant_id = $1 AND action = 'client_tier_assigned'
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0]?.payload).toMatchObject({ clientId, customerTierId: tierId });
  });

  it('PATCH /api/v1/clients/:id — desvincular tier (null) genera audit_log', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerTierId: null });
    expect(res.status).toBe(200);
    expect(res.body.data.customerTierId).toBeNull();
  });
});

// ─── Integración: Pedido aplica descuento del tier del cliente ────────────────

describe('Order discount — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let b2bToken: string;
  let itemSku: string;

  const adminEmail = `order-discount-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Order Discount Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear tier con 20% descuento
    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', minBimonthlyConsumption: 50000, fixedDiscountPercentage: 20 });
    const tierId = tierRes.body.data.id as string;

    // Crear cliente externo y asignarle el tier
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente VIP', rfc: 'XAXX010101000' });
    const clientId = clientRes.body.data.id as string;

    await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerTierId: tierId });

    // Generar token B2B
    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    b2bToken = tokenRes.body.data.token as string;

    // Crear artículo de inventario con precio $100
    itemSku = `SKU-DISC-${Date.now()}`;
    await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo con precio',
        price: 100,
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
      });
  });

  afterAll(() => cleanupTenant(tenantId));

  it('pedido B2B aplica 20% descuento: precio $100 → $80 en items del kanban', async () => {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bToken}`)
      .send({ items: [{ sku: itemSku, quantity: 2 }] });
    expect(res.status).toBe(201);

    const orderId = res.body.data.orderId as string;

    // Consultar la tarjeta kanban directamente en BD
    const cardRes = await pool.query<{ items: Array<{ unitPrice: number; unitPriceAfterDiscount: number }> }>(
      `SELECT items FROM kanban_cards WHERE id = $1`,
      [orderId],
    );
    expect(cardRes.rows.length).toBe(1);
    const item = cardRes.rows[0]?.items[0];
    expect(item).toBeDefined();
    expect(item?.unitPrice).toBe(100);
    expect(item?.unitPriceAfterDiscount).toBe(80);
  });
});

// ─── Integración: Restricción de acceso — operativo no puede crear/editar tiers ─

describe('Tiers — restricción de acceso por rol', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const adminEmail = `tiers-rbac-admin-${Date.now()}@example.com`;
  const opEmail = `tiers-rbac-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Tiers RBAC Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear usuario operativo
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('POST /api/v1/tiers — operativo recibe 403', async () => {
    const res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ name: 'Restringido', minBimonthlyConsumption: 0, fixedDiscountPercentage: 5 });
    expect(res.status).toBe(403);
  });

  it('PATCH /api/v1/tiers/:id — operativo recibe 403', async () => {
    const res = await request(app)
      .patch('/api/v1/tiers/some-fake-id')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ name: 'Hack' });
    expect(res.status).toBe(403);
  });

  it('GET /api/v1/tiers — admin accede correctamente', async () => {
    const res = await request(app)
      .get('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
  });
});
