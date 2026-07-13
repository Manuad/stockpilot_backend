import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

describe('Story 3-12: Cotización Manual desde Kanban', () => {
  let adminToken: string;
  let tenantId: string;
  let inventoryItemId: string;

  const adminEmail = `manual-quote-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Manual Quote Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear artículo de inventario para los tests
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Artículo Cotización',
        sku: `COT-SKU-${Date.now()}`,
        quantity: 100,
        warningThreshold: 10,
        criticalThreshold: 5,
        safeThreshold: 20,
      });
    expect(invRes.status).toBe(201);
    inventoryItemId = invRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
    await pool.end();
  });

  describe('AC-2: Creación de tarjeta type=quote con origin=manual', () => {
    it('POST /api/v1/kanban-cards con type=quote crea tarjeta con type=quote, origin=manual, status=backlog', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'quote',
          items: [{ name: 'Artículo Cotización', quantity: 5, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('quote');
      expect(res.body.data.origin).toBe('manual');
      expect(res.body.data.status).toBe('backlog');
    });

    it('número de cotización manual usa prefijo COT-', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'quote',
          items: [{ name: 'Artículo Cotización', quantity: 2, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.orderNumber).toMatch(/^COT-\d{3,}$/);
    });
  });

  describe('AC-3: Cotización manual NO incrementa committed_quantity', () => {
    it('crear cotización manual no modifica committed_quantity del artículo', async () => {
      // Leer committed_quantity antes
      const beforeRes = await request(app)
        .get(`/api/v1/inventory-items/${inventoryItemId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const committedBefore = beforeRes.body.data.committedQuantity as number;

      // Crear cotización
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'quote',
          items: [{ name: 'Artículo Cotización', quantity: 10, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });
      expect(res.status).toBe(201);

      // Verificar committed_quantity no cambió
      const afterRes = await request(app)
        .get(`/api/v1/inventory-items/${inventoryItemId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const committedAfter = afterRes.body.data.committedQuantity as number;

      expect(committedAfter).toBe(committedBefore);
    });
  });

  describe('AC-7: Numeración COT- independiente de ORD-', () => {
    it('crear ORD- y COT- en secuencia no mezcla contadores', async () => {
      // Crear un pedido normal
      const orderRes = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          items: [{ name: 'Artículo Cotización', quantity: 1, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });
      expect(orderRes.status).toBe(201);
      expect(orderRes.body.data.orderNumber).toMatch(/^ORD-/);

      // Crear una cotización
      const quoteRes = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'quote',
          items: [{ name: 'Artículo Cotización', quantity: 1, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });
      expect(quoteRes.status).toBe(201);
      expect(quoteRes.body.data.orderNumber).toMatch(/^COT-/);

      // Los prefijos son distintos
      expect(orderRes.body.data.orderNumber.startsWith('ORD-')).toBe(true);
      expect(quoteRes.body.data.orderNumber.startsWith('COT-')).toBe(true);
    });
  });

  describe('AC-8: Audit log registra type en creación', () => {
    it('audit_log registra kanban_card_created con payload.type=quote', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'quote',
          items: [{ name: 'Artículo Cotización', quantity: 3, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });
      expect(res.status).toBe(201);
      const cardId = res.body.data.id as string;

      const logRes = await pool.query(
        `SELECT payload FROM audit_log
         WHERE tenant_id = $1 AND action = 'kanban_card_created'
         AND payload->>'cardId' = $2`,
        [tenantId, cardId],
      );
      expect(logRes.rows.length).toBe(1);
      const payload = logRes.rows[0]?.['payload'] as Record<string, unknown>;
      expect(payload['type']).toBe('quote');
      expect(payload['origin']).toBe('manual');
    });
  });

  describe('No-regresión: type=order sigue funcionando igual', () => {
    it('POST sin type crea tarjeta con type=order y origin=manual (comportamiento existente)', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          items: [{ name: 'Artículo Cotización', quantity: 1, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('order');
      expect(res.body.data.origin).toBe('manual');
      expect(res.body.data.orderNumber).toMatch(/^ORD-/);
    });

    it('POST con type=order explícito crea tarjeta de tipo order con prefijo ORD-', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'order',
          items: [{ name: 'Artículo Cotización', quantity: 1, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('order');
      expect(res.body.data.orderNumber).toMatch(/^ORD-/);
    });

    it('crear tarjeta type=order sigue incrementando committed_quantity', async () => {
      const beforeRes = await request(app)
        .get(`/api/v1/inventory-items/${inventoryItemId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const committedBefore = beforeRes.body.data.committedQuantity as number;

      await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'order',
          items: [{ name: 'Artículo Cotización', quantity: 3, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      const afterRes = await request(app)
        .get(`/api/v1/inventory-items/${inventoryItemId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const committedAfter = afterRes.body.data.committedQuantity as number;

      expect(committedAfter).toBe(committedBefore + 3);
    });
  });

  describe('AC-2: Validación de type inválido', () => {
    it('POST con type inválido retorna HTTP 400', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'invalid_type',
          items: [{ name: 'Artículo Cotización', quantity: 1, itemId: inventoryItemId, sku: 'COT-SKU' }],
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });
  });
});
