import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

afterAll(async () => {
  await pool.end();
});

describe('Story 3.8 — Pedidos Parciales y Columna awaiting_restock', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;
  let inventoryItemId: string;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const adminEmail = `kanban-restock-${Date.now()}@example.com`;
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Kanban Restock Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `kanban-restock-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });
    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    // Artículo con 20 unidades de stock
    const itemRes = await pool.query(
      `INSERT INTO inventory_items (tenant_id, sku, name, quantity, committed_quantity, warning_threshold, critical_threshold, safe_threshold, is_active)
       VALUES ($1, 'RESTOCK-001', 'Artículo Restock', 20, 0, 5, 2, 25, true)
       RETURNING id`,
      [tenantId],
    );
    inventoryItemId = (itemRes.rows[0] as { id: string }).id;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  // ── CA-4/CA-5: committed_quantity al crear pedido ───────────────────────────

  it('CA-5: crear pedido incrementa committed_quantity del artículo', async () => {
    const beforeRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const before = (beforeRes.rows[0] as { committed_quantity: number }).committed_quantity;

    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 5, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);

    const afterRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const after = (afterRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(after).toBe(before + 5);
  });

  it('CA-5: la creación procede aunque la cantidad supere el stock disponible (no bloquea)', async () => {
    // Stock disponible = quantity - committed_quantity; creamos con más del disponible
    const stockRes = await pool.query(
      'SELECT quantity, committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const { quantity, committed_quantity } = stockRes.rows[0] as { quantity: number; committed_quantity: number };
    const exceedsBy = (quantity - committed_quantity) + 5;

    const res = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: exceedsBy, itemId: inventoryItemId }] });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('new');
  });

  // ── CA-3: Transición todo → awaiting_restock ────────────────────────────────

  it('CA-3: transición todo→awaiting_restock retorna 200 y registra audit_log', async () => {
    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 2, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    // Mover a todo primero
    await pool.query(`UPDATE kanban_cards SET status = 'todo' WHERE id = $1`, [cardId]);

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'awaiting_restock' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('awaiting_restock');

    const auditRes = await pool.query(
      `SELECT action, payload FROM audit_log
       WHERE tenant_id = $1 AND action = 'card_status_changed' AND payload->>'cardId' = $2
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId, cardId],
    );
    expect(auditRes.rows.length).toBe(1);
    const entry = auditRes.rows[0] as { action: string; payload: { from: string; to: string } };
    expect(entry.payload.from).toBe('todo');
    expect(entry.payload.to).toBe('awaiting_restock');
  });

  it('CA-3: transición todo→awaiting_restock NO modifica committed_quantity', async () => {
    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 3, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    await pool.query(`UPDATE kanban_cards SET status = 'todo' WHERE id = $1`, [cardId]);

    const beforeRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const before = (beforeRes.rows[0] as { committed_quantity: number }).committed_quantity;

    await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'awaiting_restock' });

    const afterRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const after = (afterRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(after).toBe(before);
  });

  it('CA-3: transición awaiting_restock→todo retorna 200 sin modificar committed_quantity', async () => {
    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 1, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    // Mover a awaiting_restock
    await pool.query(`UPDATE kanban_cards SET status = 'awaiting_restock' WHERE id = $1`, [cardId]);

    const beforeRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const before = (beforeRes.rows[0] as { committed_quantity: number }).committed_quantity;

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('todo');

    const afterRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const after = (afterRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(after).toBe(before);
  });

  // ── CA-6: Transición awaiting_restock → done (stock decrementado + committed liberado) ──

  it('CA-6: awaiting_restock→done decrementa quantity y libera committed_quantity', async () => {
    // Asegurar stock suficiente limpiando committed_quantity y ajustando stock
    await pool.query(
      `UPDATE inventory_items SET quantity = 50, committed_quantity = 0 WHERE id = $1`,
      [inventoryItemId],
    );

    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 4, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    // Confirmar que committed subió
    const afterCreateRes = await pool.query(
      'SELECT quantity, committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const { committed_quantity: committedAfterCreate } = afterCreateRes.rows[0] as { quantity: number; committed_quantity: number };
    expect(committedAfterCreate).toBeGreaterThanOrEqual(4);

    // Mover directamente a awaiting_restock
    await pool.query(`UPDATE kanban_cards SET status = 'awaiting_restock' WHERE id = $1`, [cardId]);

    const beforeDoneRes = await pool.query(
      'SELECT quantity, committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const { quantity: qtyBefore, committed_quantity: committedBefore } = beforeDoneRes.rows[0] as { quantity: number; committed_quantity: number };

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'done' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('done');

    const afterDoneRes = await pool.query(
      'SELECT quantity, committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const { quantity: qtyAfter, committed_quantity: committedAfter } = afterDoneRes.rows[0] as { quantity: number; committed_quantity: number };

    expect(qtyAfter).toBe(qtyBefore - 4);
    expect(committedAfter).toBe(committedBefore - 4);
  });

  // ── CA-6: Cancelar pedido activo (stock no decrementado) → liberar committed ──

  it('CA-6: cancelar pedido activo (stockDecremented=false) libera committed_quantity', async () => {
    await pool.query(
      `UPDATE inventory_items SET quantity = 50, committed_quantity = 0 WHERE id = $1`,
      [inventoryItemId],
    );

    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 6, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    const beforeCancelRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const committedBefore = (beforeCancelRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(committedBefore).toBeGreaterThanOrEqual(6);

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'canceled' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('canceled');

    const afterCancelRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const committedAfter = (afterCancelRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(committedAfter).toBe(committedBefore - 6);
  });

  it('CA-6: cancelar pedido en awaiting_restock libera committed_quantity', async () => {
    await pool.query(
      `UPDATE inventory_items SET quantity = 50, committed_quantity = 0 WHERE id = $1`,
      [inventoryItemId],
    );

    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 7, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    await pool.query(`UPDATE kanban_cards SET status = 'awaiting_restock' WHERE id = $1`, [cardId]);

    const beforeRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const committedBefore = (beforeRes.rows[0] as { committed_quantity: number }).committed_quantity;

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'canceled' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('canceled');

    const afterRes = await pool.query(
      'SELECT committed_quantity FROM inventory_items WHERE id = $1', [inventoryItemId],
    );
    const committedAfter = (afterRes.rows[0] as { committed_quantity: number }).committed_quantity;
    expect(committedAfter).toBe(committedBefore - 7);
  });

  // ── CA-2: Columna awaiting_restock visible en GET /api/v1/kanban-cards ──────

  it('CA-2: GET /api/v1/kanban-cards incluye columna awaiting_restock', async () => {
    const res = await request(app)
      .get('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Object.prototype.hasOwnProperty.call(res.body.data, 'awaiting_restock')).toBe(true);
    expect(Array.isArray(res.body.data['awaiting_restock'])).toBe(true);
  });

  it('CA-2: operativo puede ver la columna awaiting_restock', async () => {
    const res = await request(app)
      .get('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${operativoToken}`);

    expect(res.status).toBe(200);
    expect(Object.prototype.hasOwnProperty.call(res.body.data, 'awaiting_restock')).toBe(true);
  });

  // ── CA-7: API expone committedQuantity en inventory items ──────────────────

  it('CA-7: GET /api/v1/inventory-items incluye committedQuantity en cada artículo', async () => {
    const res = await request(app)
      .get('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    const item = (res.body.data as Array<Record<string, unknown>>).find(i => i['id'] === inventoryItemId);
    expect(item).toBeDefined();
    expect(typeof item!['committedQuantity']).toBe('number');
  });

  it('CA-7: GET /api/v1/inventory-items/:id incluye committedQuantity', async () => {
    const res = await request(app)
      .get(`/api/v1/inventory-items/${inventoryItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(typeof res.body.data.committedQuantity).toBe('number');
  });

  // ── Schema: committed_quantity en inventory_items ──────────────────────────

  it('inventory_items tiene columna committed_quantity con default 0', async () => {
    const res = await pool.query(
      `SELECT column_name, data_type, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'inventory_items'
         AND column_name = 'committed_quantity'`,
    );
    expect(res.rows.length).toBe(1);
    const col = res.rows[0] as { column_name: string; data_type: string; column_default: string };
    expect(col.column_name).toBe('committed_quantity');
    expect(col.data_type).toBe('integer');
    expect(col.column_default).toMatch(/^0$/);
  });

  it('kanban_cards permite status awaiting_restock en CHECK constraint', async () => {
    // Insertar directamente con awaiting_restock debe funcionar sin violar constraint
    const insertRes = await pool.query(
      `INSERT INTO kanban_cards (tenant_id, status, origin, type, is_blocked, items, order_number)
       VALUES ($1, 'awaiting_restock', 'manual', 'order', false, '[{"name":"Test","quantity":1}]', $2)
       RETURNING id, status`,
      [tenantId, `ORD-SCHEMA-${Date.now()}`],
    );
    expect(insertRes.rows.length).toBe(1);
    expect((insertRes.rows[0] as { status: string }).status).toBe('awaiting_restock');
  });

  // ── Transición inválida desde awaiting_restock → new ──────────────────────

  it('transición inválida awaiting_restock→new retorna 422 INVALID_TRANSITION', async () => {
    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 1, itemId: inventoryItemId }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    await pool.query(`UPDATE kanban_cards SET status = 'awaiting_restock' WHERE id = $1`, [cardId]);

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  // ── Operativo no puede cancelar desde awaiting_restock ──────────────────────

  it('operativo no puede cancelar desde awaiting_restock — retorna 403 FORBIDDEN', async () => {
    const createRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Artículo Restock', quantity: 1 }] });
    expect(createRes.status).toBe(201);
    const cardId = createRes.body.data.id as string;

    await pool.query(`UPDATE kanban_cards SET status = 'awaiting_restock' WHERE id = $1`, [cardId]);

    const res = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ status: 'canceled' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
