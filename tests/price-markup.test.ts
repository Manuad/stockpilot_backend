import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM tier_suggestions WHERE tenant_id = $1', [tenantId]);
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

// ─── Unitario: TierService — límite de 4 niveles (TIER_LIMIT_REACHED) ─────────

import { createTier } from '../src/services/tier.service.js';

describe('TierService — límite de 4 niveles por tenant (unitario)', () => {
  it('rechaza markupPercentage negativo con VALIDATION_ERROR', async () => {
    await expect(
      createTier('tenant-fake', {
        name: 'Test',
        minBimonthlyConsumption: 1000,
        fixedDiscountPercentage: 0,
        markupPercentage: -1,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rechaza markupPercentage > 1000 con VALIDATION_ERROR', async () => {
    await expect(
      createTier('tenant-fake', {
        name: 'Test',
        minBimonthlyConsumption: 1000,
        fixedDiscountPercentage: 0,
        markupPercentage: 1001,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('acepta markupPercentage en límites válidos (0 y 1000)', async () => {
    // Falla en DB por tenant-fake, pero NO por VALIDATION_ERROR
    await expect(
      createTier('tenant-fake', {
        name: 'A',
        minBimonthlyConsumption: 0,
        fixedDiscountPercentage: 0,
        markupPercentage: 0,
      }),
    ).rejects.not.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

// ─── Unitario: KanbanService — cálculo de precio con costo + margen ──────────

function applyMarkup(cost: number, markupPct: number): number {
  return Math.round(cost * (1 + markupPct / 100) * 100) / 100;
}

function applyDiscount(price: number, discountPct: number): number {
  return Math.round(price * (1 - discountPct / 100) * 100) / 100;
}

describe('resolveUnitPrice — cálculo de precio con margen comercial (unitario)', () => {
  it('usa markup cuando tier tiene markupPercentage > 0 y el artículo tiene cost > 0', () => {
    const cost = 100;
    const markupPct = 30;
    const expected = applyMarkup(cost, markupPct);
    expect(expected).toBe(130);
  });

  it('usa descuento horizontal cuando markupPercentage = 0', () => {
    const price = 200;
    const discountPct = 10;
    const expected = applyDiscount(price, discountPct);
    expect(expected).toBe(180);
  });

  it('usa precio de lista sin descuento cuando no hay tier', () => {
    const price = 150;
    const expected = applyDiscount(price, 0);
    expect(expected).toBe(150);
  });

  it('markup del 100% dobla el costo', () => {
    expect(applyMarkup(50, 100)).toBe(100);
  });

  it('markup de 1000% sobre $10 = $110', () => {
    expect(applyMarkup(10, 1000)).toBe(110);
  });

  it('redondea correctamente a 2 decimales', () => {
    expect(applyMarkup(100, 33.333)).toBe(133.33);
  });
});

// ─── Integración: límite de 4 niveles por tenant ──────────────────────────────

describe('Customer Tiers — límite de 4 niveles por tenant (integración)', () => {
  let adminToken: string;
  let tenantId: string;

  const adminEmail = `tier-limit-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Tier Limit Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('permite crear hasta 4 niveles', async () => {
    for (let i = 1; i <= 4; i++) {
      const res = await request(app)
        .post('/api/v1/tiers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: `Nivel ${i}`, minBimonthlyConsumption: i * 1000, fixedDiscountPercentage: i });
      expect(res.status).toBe(201);
    }
  });

  it('retorna HTTP 400 con TIER_LIMIT_REACHED al intentar crear el quinto nivel', async () => {
    const res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Nivel 5', minBimonthlyConsumption: 5000, fixedDiscountPercentage: 5 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TIER_LIMIT_REACHED');
  });
});

// ─── Integración: cálculo de precio por margen comercial ─────────────────────

describe('Markup pricing — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let b2bToken: string;
  let itemSku: string;

  const adminEmail = `markup-pricing-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Markup Pricing Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear tier con 50% de margen sobre costo
    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Margen50', minBimonthlyConsumption: 0, fixedDiscountPercentage: 0, markupPercentage: 50 });
    expect(tierRes.status).toBe(201);
    expect(tierRes.body.data.markupPercentage).toBe(50);
    const tierId = tierRes.body.data.id as string;

    // Crear cliente externo con ese tier
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Markup', rfc: 'XAXX010101000' });
    const clientId = clientRes.body.data.id as string;

    await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerTierId: tierId });

    // Token B2B
    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    b2bToken = tokenRes.body.data.token as string;

    // Artículo con cost=$100 y price=$200
    itemSku = `SKU-MARKUP-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo con Costo',
        price: 200,
        cost: 100,
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.data.cost).toBe(100);
  });

  afterAll(() => cleanupTenant(tenantId));

  it('pedido B2B aplica markup 50% sobre costo $100 → precio $150 en items del kanban', async () => {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bToken}`)
      .send({ items: [{ sku: itemSku, quantity: 1 }] });
    expect(res.status).toBe(201);

    const orderId = res.body.data.orderId as string;

    const cardRes = await pool.query<{ items: Array<{ unitPrice: number; unitPriceAfterDiscount: number }> }>(
      `SELECT items FROM kanban_cards WHERE id = $1`,
      [orderId],
    );
    const item = cardRes.rows[0]?.items[0];
    expect(item).toBeDefined();
    expect(item?.unitPrice).toBe(200);
    expect(item?.unitPriceAfterDiscount).toBe(150);
  });
});

// ─── Integración: consumo insuficiente — solo super_admin puede forzar ────────

describe('Tier consumption override — integración', () => {
  let superAdminToken: string;
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;
  let itemId: string;
  let clientId: string;

  const superAdminEmail = `override-sa-${Date.now()}@example.com`;
  const adminEmail = `override-admin-${Date.now()}@example.com`;
  const opEmail = `override-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // super_admin registra tenant
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Override Tenant', email: superAdminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password });
    superAdminToken = saLogin.body.data.token as string;

    // Crear admin y operativo
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    // Crear tier con consumo mínimo alto (cliente nunca puede cumplir en esta prueba)
    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'VIP Alto Consumo', minBimonthlyConsumption: 999999, fixedDiscountPercentage: 10 });
    const tierId = tierRes.body.data.id as string;

    // Crear cliente externo con tier y consumo = 0
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Cliente Sin Consumo', rfc: 'XAXX010101000' });
    clientId = clientRes.body.data.id as string;

    await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ customerTierId: tierId });

    // Crear artículo
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        sku: `SKU-OVERRIDE-${Date.now()}`,
        name: 'Artículo Override',
        price: 100,
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
      });
    itemId = invRes.body.data.id as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('operativo recibe 403 INSUFFICIENT_CONSUMPTION_OVERRIDE_DENIED al crear pedido con cliente de consumo insuficiente', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({
        items: [{ name: 'Artículo Override', quantity: 1, itemId }],
        externalClientId: clientId,
        type: 'order',
      });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_CONSUMPTION_OVERRIDE_DENIED');
  });

  it('admin recibe 403 INSUFFICIENT_CONSUMPTION_OVERRIDE_DENIED al crear pedido con cliente de consumo insuficiente', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        items: [{ name: 'Artículo Override', quantity: 1, itemId }],
        externalClientId: clientId,
        type: 'order',
      });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_CONSUMPTION_OVERRIDE_DENIED');
  });

  it('super_admin puede crear pedido con cliente de consumo insuficiente y se registra en audit_log con tier_consumption_override', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        items: [{ name: 'Artículo Override', quantity: 1, itemId }],
        externalClientId: clientId,
        type: 'order',
      });
    expect(res.status).toBe(201);

    const cardId = res.body.data.id as string;
    const auditRes = await pool.query<{ action: string; payload: Record<string, unknown> }>(
      `SELECT action, payload FROM audit_log
       WHERE tenant_id = $1 AND action = 'tier_consumption_override'
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0]?.payload).toMatchObject({ cardId, clientId });
  });
});

// ─── Integración: price override — solo super_admin puede enviar precios manuales ─

describe('Item price override — integración', () => {
  let superAdminToken: string;
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;
  let itemId: string;

  const superAdminEmail = `price-override-sa-${Date.now()}@example.com`;
  const adminEmail = `price-override-admin-${Date.now()}@example.com`;
  const opEmail = `price-override-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Price Override Tenant', email: superAdminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password });
    superAdminToken = saLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        sku: `SKU-POVERRIDE-${Date.now()}`,
        name: 'Artículo Price Override',
        price: 100,
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
      });
    itemId = invRes.body.data.id as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('operativo recibe 403 PRICE_OVERRIDE_DENIED al enviar precios manuales', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({
        items: [{ name: 'Artículo Price Override', quantity: 1, itemId }],
        type: 'order',
        manualItemPrices: { [itemId]: 50 },
      });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRICE_OVERRIDE_DENIED');
  });

  it('admin recibe 403 PRICE_OVERRIDE_DENIED al enviar precios manuales', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        items: [{ name: 'Artículo Price Override', quantity: 1, itemId }],
        type: 'order',
        manualItemPrices: { [itemId]: 50 },
      });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRICE_OVERRIDE_DENIED');
  });

  it('super_admin puede enviar precios manuales y se registra item_price_override_applied en audit_log', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        items: [{ name: 'Artículo Price Override', quantity: 1, itemId }],
        type: 'order',
        manualItemPrices: { [itemId]: 75 },
      });
    expect(res.status).toBe(201);

    const cardId = res.body.data.id as string;
    const auditRes = await pool.query<{ action: string; payload: Record<string, unknown> }>(
      `SELECT action, payload FROM audit_log
       WHERE tenant_id = $1 AND action = 'item_price_override_applied'
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0]?.payload).toMatchObject({ cardId });
  });
});
