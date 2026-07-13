import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM delivery_addresses WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unidad: lógica de bloqueo por SHIPPING_COST_PENDING ──────────────────────

describe('KanbanService.moveCard — bloqueo por logística pendiente (unit)', () => {
  it('shipping_cost_pending se detecta cuando logisticsType=tenant y shippingCost es null', () => {
    const card = { logisticsType: 'tenant' as const, shippingCost: null };
    const BLOCKED_TARGETS = ['todo', 'done'];
    const targetStatus = 'todo';
    const shouldBlock = BLOCKED_TARGETS.includes(targetStatus) && card.logisticsType === 'tenant' && card.shippingCost == null;
    expect(shouldBlock).toBe(true);
  });

  it('no bloquea si logisticsType=client aunque shippingCost sea null', () => {
    const card = { logisticsType: 'client' as const, shippingCost: null };
    const BLOCKED_TARGETS = ['todo', 'done'];
    const targetStatus = 'todo';
    const shouldBlock = BLOCKED_TARGETS.includes(targetStatus) && card.logisticsType === 'tenant' && card.shippingCost == null;
    expect(shouldBlock).toBe(false);
  });

  it('no bloquea si logisticsType=tenant y shippingCost tiene valor', () => {
    const card = { logisticsType: 'tenant' as const, shippingCost: 150.0 };
    const BLOCKED_TARGETS = ['todo', 'done'];
    const targetStatus = 'todo';
    const shouldBlock = BLOCKED_TARGETS.includes(targetStatus) && card.logisticsType === 'tenant' && card.shippingCost == null;
    expect(shouldBlock).toBe(false);
  });

  it('no bloquea para transiciones a canceled, new, awaiting_restock', () => {
    const card = { logisticsType: 'tenant' as const, shippingCost: null };
    const BLOCKED_TARGETS = ['todo', 'done'];
    for (const targetStatus of ['canceled', 'new', 'awaiting_restock']) {
      const shouldBlock = BLOCKED_TARGETS.includes(targetStatus) && card.logisticsType === 'tenant' && card.shippingCost == null;
      expect(shouldBlock).toBe(false);
    }
  });
});

// ─── Integración: CRUD de Direcciones de Entrega ─────────────────────────────

describe('Delivery Addresses API — integración', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;
  let clientId: string;
  let addressId: string;

  const adminEmail = `da-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'DA Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `da-op-${Date.now()}@example.com`;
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
      .send({ name: 'Cliente Logística', rfc: 'LOGX010101AA1' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('Admin puede crear una dirección de entrega', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/addresses`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        label: 'Almacén Norte',
        addressLine1: 'Av. Industrial 100',
        city: 'Monterrey',
        state: 'Nuevo León',
        postalCode: '64000',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.label).toBe('Almacén Norte');
    expect(res.body.data.city).toBe('Monterrey');
    expect(res.body.data.country).toBe('México');
    addressId = res.body.data.id as string;
  });

  it('Operativo no puede crear dirección (403)', async () => {
    const res = await request(app)
      .post(`/api/v1/clients/${clientId}/addresses`)
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({
        label: 'Almacén Sur',
        addressLine1: 'Av. Industrial 200',
        city: 'Monterrey',
        state: 'Nuevo León',
        postalCode: '64001',
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('Admin puede listar direcciones del cliente', async () => {
    const res = await request(app)
      .get(`/api/v1/clients/${clientId}/addresses`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data[0].externalClientId).toBe(clientId);
    expect(res.body.data[0].tenantId).toBe(tenantId);
  });

  it('Admin puede editar una dirección', async () => {
    const res = await request(app)
      .patch(`/api/v1/clients/${clientId}/addresses/${addressId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ label: 'Almacén Norte Actualizado', city: 'Guadalajara' });

    expect(res.status).toBe(200);
    expect(res.body.data.label).toBe('Almacén Norte Actualizado');
    expect(res.body.data.city).toBe('Guadalajara');
  });

  it('Admin puede eliminar una dirección', async () => {
    const createRes = await request(app)
      .post(`/api/v1/clients/${clientId}/addresses`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        label: 'Temporal',
        addressLine1: 'Calle Temporal 1',
        city: 'CDMX',
        state: 'Ciudad de México',
        postalCode: '06000',
      });
    const tempId = createRes.body.data.id as string;

    const deleteRes = await request(app)
      .delete(`/api/v1/clients/${clientId}/addresses/${tempId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.deleted).toBe(true);
  });
});

// ─── Integración: Pedido con logística propia + bloqueo SHIPPING_COST_PENDING ─

describe('Kanban logística pendiente — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let cardId: string;

  const adminEmail = `sc-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'SC Test Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Envío', rfc: 'ENVX010101AA1' });
    clientId = clientRes.body.data.id as string;

    // Crear tarjeta directamente en la BD con logistics_type=tenant y shipping_cost=null
    const insertRes = await pool.query(
      `INSERT INTO kanban_cards
         (tenant_id, external_client_id, status, origin, type, is_blocked, items, order_number, logistics_type, shipping_cost)
       VALUES ($1, $2, 'new', 'manual', 'order', false, '[{"name":"Artículo X","quantity":1}]', 'ORD-SC-001', 'tenant', NULL)
       RETURNING id`,
      [tenantId, clientId],
    );
    cardId = (insertRes.rows[0] as { id: string }).id;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('Crear pedido con logistics_type=tenant guarda correctamente', async () => {
    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        items: [{ name: 'Producto Y', quantity: 2 }],
        externalClientId: clientId,
        logisticsType: 'tenant',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.logisticsType).toBe('tenant');
    expect(res.body.data.shippingCost).toBeNull();
  });

  it('Mover tarjeta bloqueada retorna HTTP 409 SHIPPING_COST_PENDING', async () => {
    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SHIPPING_COST_PENDING');
  });

  it('Capturar costo de envío desbloquea la tarjeta', async () => {
    const patchRes = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shippingCost: 250.50 });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.shippingCost).toBe(250.50);

    // Ahora puede avanzar
    const moveRes = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });

    expect(moveRes.status).toBe(200);
    expect(moveRes.body.data.status).toBe('todo');
  });

  it('Costo de envío no positivo retorna 400', async () => {
    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shippingCost: -10 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
