import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query("DELETE FROM tier_suggestions WHERE tenant_id = $1", [tenantId]);
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM customer_tiers WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Integración: mover pedido a done recalcula consumo y genera sugerencia ──────

describe('Bimonthly consumption — mover tarjeta a done genera sugerencia', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let tierId: string;
  let b2bToken: string;
  let itemSku: string;
  let cardId: string;

  const adminEmail = `bimonthly-done-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Bimonthly Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear tier con umbral de 100 para facilitar la prueba
    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Oro', minBimonthlyConsumption: 100, fixedDiscountPercentage: 10 });
    expect(tierRes.status).toBe(201);
    tierId = tierRes.body.data.id as string;

    // Crear cliente externo sin tier
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Sugerencia', rfc: 'XAXX010101000' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;

    // Generar token B2B
    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenRes.status).toBe(201);
    b2bToken = tokenRes.body.data.token as string;

    // Crear artículo con precio 200 (2 unidades = total 400, > umbral 100)
    itemSku = `SKU-BIMEST-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo Bimestral',
        price: 200,
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
      });
    expect(invRes.status).toBe(201);

    // Crear pedido B2B
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bToken}`)
      .send({ items: [{ sku: itemSku, quantity: 2 }] });
    expect(orderRes.status).toBe(201);
    cardId = orderRes.body.data.orderId as string;
  });

  afterAll(() => cleanupTenant(tenantId));

  it('mover tarjeta de backlog a new, new a todo', async () => {
    const toNew = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' });
    expect(toNew.status).toBe(200);

    const toTodo = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });
    expect(toTodo.status).toBe(200);
  });

  it('mover tarjeta a done recalcula consumo y genera sugerencia pending', async () => {
    const toDone = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'done' });
    expect(toDone.status).toBe(200);

    // Verificar consumo actualizado
    const clientRow = await pool.query<{ bimonthly_consumption: string }>(
      'SELECT bimonthly_consumption FROM external_clients WHERE id = $1',
      [clientId],
    );
    expect(parseFloat(clientRow.rows[0]!.bimonthly_consumption)).toBeGreaterThan(0);

    // Verificar sugerencia creada
    const suggRow = await pool.query<{ status: string; suggested_tier_id: string }>(
      "SELECT status, suggested_tier_id FROM tier_suggestions WHERE tenant_id = $1 AND client_id = $2 AND status = 'pending'",
      [tenantId, clientId],
    );
    expect(suggRow.rows.length).toBe(1);
    expect(suggRow.rows[0]!.suggested_tier_id).toBe(tierId);
  });

  it('no genera sugerencia duplicada si ya existe una pending', async () => {
    // Crear otro pedido y moverlo a done
    const orderRes2 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bToken}`)
      .send({ items: [{ sku: itemSku, quantity: 2 }] });
    expect(orderRes2.status).toBe(201);
    const cardId2 = orderRes2.body.data.orderId as string;

    await request(app).patch(`/api/v1/kanban/${cardId2}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'new' });
    await request(app).patch(`/api/v1/kanban/${cardId2}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'todo' });
    await request(app).patch(`/api/v1/kanban/${cardId2}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'done' });

    const suggRows = await pool.query<{ id: string }>(
      "SELECT id FROM tier_suggestions WHERE tenant_id = $1 AND client_id = $2 AND status = 'pending'",
      [tenantId, clientId],
    );
    expect(suggRows.rows.length).toBe(1); // sigue siendo 1
  });
});

// ─── Integración: aprobar sugerencia actualiza tier y registra en audit_log ──────

describe('Aprobar sugerencia — actualiza tier y audit_log', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let tierId: string;

  const adminEmail = `approve-tier-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Approve Tier Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const tierRes = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Platino', minBimonthlyConsumption: 500, fixedDiscountPercentage: 15 });
    tierId = tierRes.body.data.id as string;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Aprobación', rfc: 'XAXX010101000' });
    clientId = clientRes.body.data.id as string;

    // Insertar sugerencia pendiente directamente
    await pool.query(
      `INSERT INTO tier_suggestions (tenant_id, client_id, current_tier_id, suggested_tier_id, accumulated_consumption)
       VALUES ($1, $2, NULL, $3, 600)`,
      [tenantId, clientId, tierId],
    );
  });

  afterAll(() => cleanupTenant(tenantId));

  it('GET /api/v1/clients/:id/tier-suggestion devuelve la sugerencia pending', async () => {
    const res = await request(app)
      .get(`/api/v1/clients/${clientId}/tier-suggestion`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'pending', suggestedTierId: tierId });
  });

  it('POST /api/v1/clients/:id/approve-tier actualiza tier y audit_log', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/approve-tier`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const clientRow = await pool.query<{ customer_tier_id: string }>(
      'SELECT customer_tier_id FROM external_clients WHERE id = $1',
      [clientId],
    );
    expect(clientRow.rows[0]!.customer_tier_id).toBe(tierId);

    const auditRow = await pool.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE tenant_id = $1 AND action = 'client_tier_updated' ORDER BY created_at DESC LIMIT 1",
      [tenantId],
    );
    expect(auditRow.rows.length).toBe(1);

    const suggRow = await pool.query<{ status: string }>(
      'SELECT status FROM tier_suggestions WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 1',
      [tenantId, clientId],
    );
    expect(suggRow.rows[0]!.status).toBe('approved');
  });
});

// ─── Integración: rechazar sugerencia mantiene tier actual ───────────────────────

describe('Rechazar sugerencia — mantiene tier actual', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let existingTierId: string;
  let suggestedTierId: string;

  const adminEmail = `reject-tier-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Reject Tier Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const tier1Res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bronce', minBimonthlyConsumption: 1000, fixedDiscountPercentage: 5 });
    existingTierId = tier1Res.body.data.id as string;

    const tier2Res = await request(app)
      .post('/api/v1/tiers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Plata', minBimonthlyConsumption: 5000, fixedDiscountPercentage: 10 });
    suggestedTierId = tier2Res.body.data.id as string;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Rechazo', rfc: 'XAXX010101000' });
    clientId = clientRes.body.data.id as string;

    // Asignar tier existente al cliente
    await request(app)
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerTierId: existingTierId });

    // Insertar sugerencia pendiente directamente
    await pool.query(
      `INSERT INTO tier_suggestions (tenant_id, client_id, current_tier_id, suggested_tier_id, accumulated_consumption)
       VALUES ($1, $2, $3, $4, 6000)`,
      [tenantId, clientId, existingTierId, suggestedTierId],
    );
  });

  afterAll(() => cleanupTenant(tenantId));

  it('POST /api/v1/clients/:id/reject-tier mantiene tier actual y marca rejected', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/reject-tier`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const clientRow = await pool.query<{ customer_tier_id: string }>(
      'SELECT customer_tier_id FROM external_clients WHERE id = $1',
      [clientId],
    );
    expect(clientRow.rows[0]!.customer_tier_id).toBe(existingTierId);

    const suggRow = await pool.query<{ status: string; resolved_at: string }>(
      'SELECT status, resolved_at FROM tier_suggestions WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 1',
      [tenantId, clientId],
    );
    expect(suggRow.rows[0]!.status).toBe('rejected');
    expect(suggRow.rows[0]!.resolved_at).not.toBeNull();
  });
});
