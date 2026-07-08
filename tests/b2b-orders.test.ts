import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { createHash } from 'crypto';
import { app } from '../src/app.js';
import { hashToken } from '../src/services/token.service.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Unidad: hashToken (SHA-256) ───────────────────────────────────────────────

describe('hashToken — unit', () => {
  it('produce hash SHA-256 hexadecimal de 64 caracteres', () => {
    const h = hashToken('mi-token-secreto');
    expect(h).toHaveLength(64);
    expect(h).toBe(createHash('sha256').update('mi-token-secreto').digest('hex'));
  });

  it('hashes distintos para tokens distintos', () => {
    expect(hashToken('a')).not.toBe(hashToken('b'));
  });
});

// ─── Integración: Pedidos B2B vía API ─────────────────────────────────────────

describe('B2B Orders API — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let b2bToken: string;
  let itemId: string;
  let itemSku: string;

  const adminEmail = `b2b-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // 1. Registrar tenant y obtener tokens de admin
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'B2B Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // 2. Crear cliente externo
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente B2B Test', rfc: 'BBTX010101AA1' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;

    // 3. Generar token B2B
    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenRes.status).toBe(201);
    b2bToken = tokenRes.body.data.token as string;

    // 4. Crear artículo en inventario
    itemSku = `SKU-B2B-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo B2B Test',
        quantity: 100,
        warningThreshold: 10,
        criticalThreshold: 5,
        safeThreshold: 5,
      });
    expect(invRes.status).toBe(201);
    itemId = invRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  // ── AC-1: Autenticación del Middleware ─────────────────────────────────────

  describe('AC-1: Autenticación del Cliente Externo', () => {
    it('retorna 401 sin header Authorization', async () => {
      const res = await request(app).post('/api/v1/orders').send({ items: [] });
      expect(res.status).toBe(401);
    });

    it('retorna 401 con token inválido', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', 'Bearer token-que-no-existe')
        .send({ items: [{ sku: itemSku, quantity: 1 }] });
      expect(res.status).toBe(401);
    });

    it('retorna 403 con TOKEN_PAUSED cuando el token está pausado', async () => {
      // Crear y pausar un token nuevo
      const newTokenRes = await request(app)
        .post(`/api/v1/clients/${clientId}/tokens`)
        .set('Authorization', `Bearer ${adminToken}`);
      const pauseTokenId = newTokenRes.body.data.id as string;
      const pauseTokenPlain = newTokenRes.body.data.token as string;

      await request(app)
        .patch(`/api/v1/clients/${clientId}/tokens/${pauseTokenId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'paused' });

      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${pauseTokenPlain}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('TOKEN_PAUSED');

      // Cleanup
      await request(app)
        .patch(`/api/v1/clients/${clientId}/tokens/${pauseTokenId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'revoked' });
    });

    it('retorna 401 con token revocado', async () => {
      const newTokenRes = await request(app)
        .post(`/api/v1/clients/${clientId}/tokens`)
        .set('Authorization', `Bearer ${adminToken}`);
      const revokeTokenId = newTokenRes.body.data.id as string;
      const revokeTokenPlain = newTokenRes.body.data.token as string;

      await request(app)
        .patch(`/api/v1/clients/${clientId}/tokens/${revokeTokenId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'revoked' });

      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${revokeTokenPlain}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });

      expect(res.status).toBe(401);
    });

    it('adjunta req.tenant con role=external_client al autenticar con token válido', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });
      // Verificar que el request llega al controlador (al menos 201 o 400 de validación, no 401/403)
      expect([200, 201, 400]).toContain(res.status);
    });

    it('el tenantId no puede ser sobrescrito desde el body', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({
          tenantId: 'hacker-tenant-id',
          items: [{ sku: itemSku, quantity: 1 }],
        });
      // Si pasa autenticación, el tenantId del body debe ser ignorado
      if (res.status === 201) {
        const card = await pool.query(
          'SELECT tenant_id FROM kanban_cards WHERE id = $1',
          [res.body.data.orderId],
        );
        expect(card.rows[0]?.['tenant_id']).toBe(tenantId);
        expect(card.rows[0]?.['tenant_id']).not.toBe('hacker-tenant-id');
      }
    });
  });

  // ── AC-2: Validación de Solicitud (Zod) ────────────────────────────────────

  describe('AC-2: Validación de la Solicitud', () => {
    it('retorna 400 si items es un array vacío', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('retorna 400 si sku es vacío', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: '', quantity: 1 }] });
      expect(res.status).toBe(400);
    });

    it('retorna 400 si quantity no es entero positivo', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 0 }] });
      expect(res.status).toBe(400);
    });

    it('retorna 400 si quantity es negativo', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: -5 }] });
      expect(res.status).toBe(400);
    });

    it('retorna 400 si quantity es decimal', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1.5 }] });
      expect(res.status).toBe(400);
    });

    it('retorna 400 si falta el campo items', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({});
      expect(res.status).toBe(400);
    });
  });

  // ── AC-3: Cálculo FIFO y creación de pedido ────────────────────────────────

  describe('AC-3: Cálculo FIFO y Creación de Pedido', () => {
    it('crea pedido con cantidad confirmada completa cuando hay stock suficiente', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 10 }] });

      expect(res.status).toBe(201);
      expect(res.body.data).toHaveProperty('orderId');
      expect(res.body.data).toHaveProperty('orderNumber');
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].sku).toBe(itemSku);
      expect(res.body.data.items[0].requestedQuantity).toBe(10);
      expect(res.body.data.items[0].confirmedQuantity).toBe(10);
    });

    it('no expone stock ni safe_threshold en la respuesta', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 5 }] });

      expect(res.status).toBe(201);
      const itemResult = res.body.data.items[0] as Record<string, unknown>;
      expect(itemResult).not.toHaveProperty('stock');
      expect(itemResult).not.toHaveProperty('safeThreshold');
      expect(itemResult).not.toHaveProperty('safe_threshold');
      expect(itemResult).not.toHaveProperty('quantity_available');
    });

    it('crea la tarjeta Kanban con status=backlog y origin=api en la BD', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 3 }] });

      expect(res.status).toBe(201);
      const orderId = res.body.data.orderId as string;

      const dbRes = await pool.query(
        'SELECT status, origin, type, is_blocked FROM kanban_cards WHERE id = $1',
        [orderId],
      );
      expect(dbRes.rows[0]?.['status']).toBe('backlog');
      expect(dbRes.rows[0]?.['origin']).toBe('api');
      expect(dbRes.rows[0]?.['type']).toBe('order');
      expect(dbRes.rows[0]?.['is_blocked']).toBe(false);
    });

    it('aplica FIFO: confirmedQuantity = max(0, S_avail - safe_threshold) cuando stock escaso', async () => {
      // Crear item con stock bajo
      const skuLow = `SKU-LOW-${Date.now()}`;
      const invRes = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sku: skuLow,
          name: 'Item Stock Bajo',
          quantity: 10,
          warningThreshold: 5,
          criticalThreshold: 2,
          safeThreshold: 5,
        });
      expect(invRes.status).toBe(201);

      // Pedir 8 unidades (10 - 8 = 2 < safe_threshold=5) → confirmedQty = max(0, 10-5) = 5
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: skuLow, quantity: 8 }] });

      expect(res.status).toBe(201);
      expect(res.body.data.items[0].requestedQuantity).toBe(8);
      expect(res.body.data.items[0].confirmedQuantity).toBe(5);
    });

    it('crea tarjeta is_blocked=true cuando confirmedQuantity es 0 y retorna 201', async () => {
      const skuBlocked = `SKU-BLOCKED-${Date.now()}`;
      const invRes = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sku: skuBlocked,
          name: 'Item Bloqueado Test',
          quantity: 5,
          warningThreshold: 3,
          criticalThreshold: 1,
          safeThreshold: 5,
        });
      expect(invRes.status).toBe(201);

      // Pedir 10 unidades: S_avail = 5, safe_threshold=5 → confirmedQty = max(0, 5-5) = 0 → blocked
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: skuBlocked, quantity: 10 }] });

      expect(res.status).toBe(201);
      expect(res.body.data.items[0].confirmedQuantity).toBe(0);

      const dbRes = await pool.query(
        'SELECT is_blocked FROM kanban_cards WHERE id = $1',
        [res.body.data.orderId],
      );
      expect(dbRes.rows[0]?.['is_blocked']).toBe(true);
    });

    it('registra audit_log con acción kanban_card_created y origin=api', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });

      expect(res.status).toBe(201);
      const orderId = res.body.data.orderId as string;

      const auditRes = await pool.query(
        `SELECT payload FROM audit_log
         WHERE tenant_id = $1 AND action = 'kanban_card_created' AND payload->>'cardId' = $2`,
        [tenantId, orderId],
      );
      expect(auditRes.rows.length).toBeGreaterThan(0);
      expect(auditRes.rows[0]?.['payload']).toMatchObject({ origin: 'api' });
    });

    it('retorna 400 si el SKU no existe', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: 'SKU-NO-EXISTE-XYZ', quantity: 1 }] });
      expect(res.status).toBe(400);
    });

    it('el numero de pedido sigue el formato ORD-NNN', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });

      expect(res.status).toBe(201);
      expect(res.body.data.orderNumber).toMatch(/^ORD-\d+$/);
    });
  });

  // ── AC-5: GET /api/v1/orders/:id ───────────────────────────────────────────

  describe('AC-5: Consulta de Pedido por ID', () => {
    let orderId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 2 }] });
      expect(res.status).toBe(201);
      orderId = res.body.data.orderId as string;
    });

    it('retorna 200 con detalle del pedido propio', async () => {
      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${b2bToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(orderId);
      expect(res.body.data).toHaveProperty('orderNumber');
      expect(res.body.data).toHaveProperty('status');
      expect(res.body.data).toHaveProperty('createdAt');
      expect(Array.isArray(res.body.data.items)).toBe(true);
    });

    it('retorna 404 si el pedido pertenece a otro tenant (no fuga de información)', async () => {
      // Crear un segundo tenant con su propio cliente y token
      const email2 = `b2b-tenant2-${Date.now()}@example.com`;
      const regRes2 = await request(app)
        .post('/api/v1/auth/register')
        .send({ tenantName: 'Otro B2B Tenant', email: email2, password });
      const tenantId2 = regRes2.body.data.tenantId as string;
      const loginRes2 = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: email2, password });
      const adminToken2 = loginRes2.body.data.token as string;

      const clientRes2 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${adminToken2}`)
        .send({ name: 'Cliente B2B Test 2', rfc: 'BBTX020202AB2' });
      const clientId2 = clientRes2.body.data.id as string;

      const tokenRes2 = await request(app)
        .post(`/api/v1/clients/${clientId2}/tokens`)
        .set('Authorization', `Bearer ${adminToken2}`);
      const b2bToken2 = tokenRes2.body.data.token as string;

      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${b2bToken2}`);

      expect(res.status).toBe(404);

      await cleanupTenant(tenantId2);
    });

    it('retorna 404 si el pedido pertenece a otro cliente del mismo tenant', async () => {
      // Crear un segundo cliente externo en el mismo tenant
      const clientRes2 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Cliente B2B Test 2', rfc: 'BBTX020202CC3' });
      const clientId2 = clientRes2.body.data.id as string;

      const tokenRes2 = await request(app)
        .post(`/api/v1/clients/${clientId2}/tokens`)
        .set('Authorization', `Bearer ${adminToken}`);
      const b2bToken2 = tokenRes2.body.data.token as string;

      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${b2bToken2}`);

      expect(res.status).toBe(404);
    });

    it('retorna 404 para ID inexistente (no fuga de información)', async () => {
      const fakeId = '00000000-0000-4000-a000-000000000000';
      const res = await request(app)
        .get(`/api/v1/orders/${fakeId}`)
        .set('Authorization', `Bearer ${b2bToken}`);
      expect(res.status).toBe(404);
    });

    it('la respuesta no expone stock ni safe_threshold', async () => {
      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${b2bToken}`);

      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body);
      expect(body).not.toContain('safe_threshold');
      expect(body).not.toContain('safeThreshold');
      expect(body).not.toContain('stock_available');
    });
  });

  // ── Aislamiento multi-tenant (AD-2) ────────────────────────────────────────

  describe('Aislamiento Multi-tenant (AD-2)', () => {
    it('un token de otro tenant no puede crear pedidos en el tenant principal', async () => {
      const email2 = `b2b-isolation-${Date.now()}@example.com`;
      const regRes2 = await request(app)
        .post('/api/v1/auth/register')
        .send({ tenantName: 'Isolation Tenant', email: email2, password });
      const tenantId2 = regRes2.body.data.tenantId as string;
      const loginRes2 = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: email2, password });
      const adminToken2 = loginRes2.body.data.token as string;

      const clientRes2 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${adminToken2}`)
        .send({ name: 'Cliente Isolation', rfc: 'ISOX010101DD4' });
      const clientId2 = clientRes2.body.data.id as string;

      // Crear el mismo SKU en el segundo tenant
      const skuIsolation = `SKU-ISO-${Date.now()}`;
      await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken2}`)
        .send({
          sku: skuIsolation,
          name: 'Artículo Isolation',
          quantity: 50,
          warningThreshold: 5,
          criticalThreshold: 2,
          safeThreshold: 2,
        });

      const tokenRes2 = await request(app)
        .post(`/api/v1/clients/${clientId2}/tokens`)
        .set('Authorization', `Bearer ${adminToken2}`);
      const b2bToken2 = tokenRes2.body.data.token as string;

      // El token del tenant2 NO debería poder acceder al SKU del tenant1
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken2}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });

      // El SKU pertenece al tenant1, no al tenant2 — debe ser 400 (SKU no encontrado)
      expect(res.status).toBe(400);

      await cleanupTenant(tenantId2);
    });
  });
});
