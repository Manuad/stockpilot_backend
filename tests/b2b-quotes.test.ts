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
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('B2B Quotes API — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let b2bToken: string;
  let itemId: string;
  let itemSku: string;
  let limitedItemId: string;
  let limitedItemSku: string;

  const adminEmail = `quotes-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // 1. Registrar tenant
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Quotes Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // 2. Crear cliente externo y token B2B
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Cotizaciones Test', rfc: 'CQTX010101AA1' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;

    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenRes.status).toBe(201);
    b2bToken = tokenRes.body.data.token as string;

    // 3. Artículo con stock abundante (safeThreshold=5, qty=100)
    itemSku = `SKU-QUOTE-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo Cotización Test',
        quantity: 100,
        warningThreshold: 10,
        criticalThreshold: 5,
        safeThreshold: 5,
      });
    expect(invRes.status).toBe(201);
    itemId = invRes.body.data.id as string;

    // 4. Artículo con stock limitado (safeThreshold=5, qty=8) → solo 3 disponibles tras FIFO
    limitedItemSku = `SKU-QUOTE-LTD-${Date.now()}`;
    const limitedInvRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: limitedItemSku,
        name: 'Artículo Stock Limitado',
        quantity: 8,
        warningThreshold: 3,
        criticalThreshold: 1,
        safeThreshold: 5,
      });
    expect(limitedInvRes.status).toBe(201);
    limitedItemId = limitedInvRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  // ── AC-1: Recepción de cotización vía API ──────────────────────────────────

  describe('AC-1: Recepción de cotización vía API', () => {
    it('POST /api/v1/orders con type="quote" crea tarjeta con type=quote, sin FIFO, HTTP 201', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: itemSku, quantity: 50 }] });

      expect(res.status).toBe(201);
      expect(res.body.data).toHaveProperty('orderId');
      expect(res.body.data).toHaveProperty('orderNumber');
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].confirmedQuantity).toBe(50);
      expect(res.body.data.items[0].requestedQuantity).toBe(50);

      // Verificar en DB que type='quote' e is_blocked=false
      const dbCard = await pool.query(
        'SELECT type, is_blocked, status FROM kanban_cards WHERE id = $1',
        [res.body.data.orderId],
      );
      expect(dbCard.rows[0]?.['type']).toBe('quote');
      expect(dbCard.rows[0]?.['is_blocked']).toBe(false);
      expect(dbCard.rows[0]?.['status']).toBe('backlog');
    });

    it('cotización no aplica FIFO aunque el stock sea insuficiente para safe_threshold', async () => {
      // limitedItem: qty=8, safeThreshold=5 → FIFO dejaría solo 3, pero cotización no ajusta
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: limitedItemSku, quantity: 7 }] });

      expect(res.status).toBe(201);
      expect(res.body.data.items[0].confirmedQuantity).toBe(7);
      expect(res.body.data.items[0].requestedQuantity).toBe(7);

      // La tarjeta de cotización NO debe bloquear stock disponible para otros pedidos
      const dbCard = await pool.query(
        'SELECT type, is_blocked FROM kanban_cards WHERE id = $1',
        [res.body.data.orderId],
      );
      expect(dbCard.rows[0]?.['type']).toBe('quote');
      expect(dbCard.rows[0]?.['is_blocked']).toBe(false);
    });

    it('POST /api/v1/orders sin type (o type="order") → comportamiento existente con FIFO', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 5 }] });

      expect(res.status).toBe(201);
      // Debe crear type='order' (default)
      const dbCard = await pool.query(
        'SELECT type, status FROM kanban_cards WHERE id = $1',
        [res.body.data.orderId],
      );
      expect(dbCard.rows[0]?.['type']).toBe('order');
      expect(dbCard.rows[0]?.['status']).toBe('backlog');
    });

    it('audit_log registra kanban_card_created para cotización', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: itemSku, quantity: 3 }] });

      expect(res.status).toBe(201);

      const auditRows = await pool.query(
        `SELECT action FROM audit_log WHERE tenant_id=$1 AND payload->>'cardId'=$2`,
        [tenantId, res.body.data.orderId],
      );
      expect(auditRows.rows.some(r => r['action'] === 'kanban_card_created')).toBe(true);
    });
  });

  // ── AC-3 & AC-4: Confirmación de cotización con FIFO ──────────────────────

  describe('AC-3 & AC-4: Confirmación de cotización', () => {
    let quoteCardId: string;
    let quoteItemId: string;

    beforeAll(async () => {
      // Crear cotización base para los tests de confirmación
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: itemSku, quantity: 10 }] });
      expect(res.status).toBe(201);
      quoteCardId = res.body.data.orderId as string;

      // Obtener el itemId desde la tarjeta
      const dbCard = await pool.query(
        'SELECT items FROM kanban_cards WHERE id = $1',
        [quoteCardId],
      );
      const items = dbCard.rows[0]?.['items'] as Array<{ itemId: string }>;
      quoteItemId = items[0]!.itemId;
    });

    it('confirm-quote sin ajustes: tarjeta pasa a type=order, status=new, adjustments=[]', async () => {
      const res = await request(app)
        .post(`/api/v1/kanban-cards/${quoteCardId}/confirm-quote`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ itemId: quoteItemId, quantity: 5 }] });

      expect(res.status).toBe(200);
      expect(res.body.data.card.type).toBe('order');
      expect(res.body.data.card.status).toBe('new');
      expect(res.body.data.adjustments).toHaveLength(0);

      // Verificar en DB
      const dbCard = await pool.query(
        'SELECT type, status FROM kanban_cards WHERE id = $1',
        [quoteCardId],
      );
      expect(dbCard.rows[0]?.['type']).toBe('order');
      expect(dbCard.rows[0]?.['status']).toBe('new');
    });

    it('confirm-quote con stock insuficiente → tarjeta convertida con FIFO, adjustments lista cambios', async () => {
      // Crear nueva cotización con artículo limitado
      const quoteRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: limitedItemSku, quantity: 7 }] });
      expect(quoteRes.status).toBe(201);
      const limitedQuoteId = quoteRes.body.data.orderId as string;

      const dbCard = await pool.query(
        'SELECT items FROM kanban_cards WHERE id = $1',
        [limitedQuoteId],
      );
      const items = dbCard.rows[0]?.['items'] as Array<{ itemId: string }>;
      const ltdItemId = items[0]!.itemId;

      // Confirmar con cantidad mayor al disponible tras safe_threshold
      const res = await request(app)
        .post(`/api/v1/kanban-cards/${limitedQuoteId}/confirm-quote`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ itemId: ltdItemId, quantity: 7 }] });

      expect(res.status).toBe(200);
      expect(res.body.data.card.type).toBe('order');
      expect(res.body.data.card.status).toBe('new');
      expect(res.body.data.adjustments.length).toBeGreaterThan(0);
      expect(res.body.data.adjustments[0].requestedQuantity).toBe(7);
    });

    it('confirm-quote sobre tarjeta que NO es quote → HTTP 400', async () => {
      // Crear un pedido normal (type=order)
      const orderRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });
      expect(orderRes.status).toBe(201);
      const regularCardId = orderRes.body.data.orderId as string;

      const dbCard = await pool.query(
        'SELECT items FROM kanban_cards WHERE id = $1',
        [regularCardId],
      );
      const items = dbCard.rows[0]?.['items'] as Array<{ itemId: string }>;
      const regularItemId = items[0]!.itemId;

      const res = await request(app)
        .post(`/api/v1/kanban-cards/${regularCardId}/confirm-quote`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ itemId: regularItemId, quantity: 1 }] });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('audit_log contiene quote_confirmed tras confirmación', async () => {
      // Crear y confirmar nueva cotización
      const quoteRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: itemSku, quantity: 2 }] });
      expect(quoteRes.status).toBe(201);
      const auditQuoteId = quoteRes.body.data.orderId as string;

      const dbCard = await pool.query(
        'SELECT items FROM kanban_cards WHERE id = $1',
        [auditQuoteId],
      );
      const items = dbCard.rows[0]?.['items'] as Array<{ itemId: string }>;
      const auditItemId = items[0]!.itemId;

      await request(app)
        .post(`/api/v1/kanban-cards/${auditQuoteId}/confirm-quote`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ itemId: auditItemId, quantity: 2 }] });

      const auditRows = await pool.query(
        `SELECT action FROM audit_log WHERE tenant_id=$1 AND payload->>'cardId'=$2`,
        [tenantId, auditQuoteId],
      );
      expect(auditRows.rows.some(r => r['action'] === 'quote_confirmed')).toBe(true);
    });
  });

  // ── AC-5: Rechazo de cotización ────────────────────────────────────────────

  describe('AC-5: Rechazo de cotización', () => {
    it('reject-quote: tarjeta pasa a canceled, sin descuento de stock, audit_log con quote_rejected', async () => {
      // Crear cotización
      const quoteRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: itemSku, quantity: 5 }] });
      expect(quoteRes.status).toBe(201);
      const rejectQuoteId = quoteRes.body.data.orderId as string;

      // Obtener stock actual antes del rechazo
      const stockBefore = await pool.query(
        'SELECT quantity FROM inventory_items WHERE id = $1',
        [itemId],
      );
      const qtyBefore = stockBefore.rows[0]?.['quantity'] as number;

      // Rechazar
      const res = await request(app)
        .post(`/api/v1/kanban-cards/${rejectQuoteId}/reject-quote`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('canceled');

      // Stock no debe haber cambiado
      const stockAfter = await pool.query(
        'SELECT quantity FROM inventory_items WHERE id = $1',
        [itemId],
      );
      expect(stockAfter.rows[0]?.['quantity']).toBe(qtyBefore);

      // audit_log debe contener quote_rejected
      const auditRows = await pool.query(
        `SELECT action FROM audit_log WHERE tenant_id=$1 AND payload->>'cardId'=$2`,
        [tenantId, rejectQuoteId],
      );
      expect(auditRows.rows.some(r => r['action'] === 'quote_rejected')).toBe(true);
    });

    it('reject-quote sobre tarjeta que NO es quote → HTTP 400', async () => {
      // Crear un pedido normal
      const orderRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: itemSku, quantity: 1 }] });
      expect(orderRes.status).toBe(201);
      const regularCardId = orderRes.body.data.orderId as string;

      const res = await request(app)
        .post(`/api/v1/kanban-cards/${regularCardId}/reject-quote`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('reject-quote sin autenticación → HTTP 401', async () => {
      const res = await request(app)
        .post('/api/v1/kanban-cards/some-id/reject-quote');

      expect(res.status).toBe(401);
    });
  });

  // ── Verificación de regresión: getAllocatedPendingQuantity excluye quotes ──

  describe('Regresión: cotizaciones NO bloquean stock para pedidos de tipo order', () => {
    it('cotización en backlog no afecta el stock disponible para nuevos pedidos order', async () => {
      // Artículo con stock marginal: qty=10, safeThreshold=5 → disponible=5
      const marginSku = `SKU-MARGIN-${Date.now()}`;
      const marginInvRes = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sku: marginSku,
          name: 'Artículo Margen',
          quantity: 10,
          warningThreshold: 3,
          criticalThreshold: 1,
          safeThreshold: 5,
        });
      expect(marginInvRes.status).toBe(201);
      const marginItemSku = marginSku;

      // Crear cotización por 8 unidades (NO debe bloquear stock en FIFO)
      const quoteRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ type: 'quote', items: [{ sku: marginItemSku, quantity: 8 }] });
      expect(quoteRes.status).toBe(201);

      // Crear pedido normal por 5 unidades — debería funcionar sin ser bloqueado por la cotización
      const orderRes = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${b2bToken}`)
        .send({ items: [{ sku: marginItemSku, quantity: 5 }] });
      expect(orderRes.status).toBe(201);
      // confirmedQuantity debe ser 5 (cotización no bloquea stock)
      expect(orderRes.body.data.items[0].confirmedQuantity).toBe(5);
    });
  });
});
