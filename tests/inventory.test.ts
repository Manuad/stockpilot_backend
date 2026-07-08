import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';
import { evaluateAlertStatus } from '../src/services/alert.service.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('Inventory Items CRUD', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;
  let itemId: string;

  const adminEmail = `inv-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    // Register tenant (creates super_admin)
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Inventory Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    // Login as super_admin
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Create an operativo user
    const opEmail = `inv-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  describe('POST /api/v1/inventory-items', () => {
    it('crea artículo como admin y retorna 201', async () => {
      const res = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku: 'SKU-001', name: 'Artículo de prueba', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ sku: 'SKU-001', name: 'Artículo de prueba', quantity: 0, isActive: true });
      itemId = res.body.data.id as string;
    });

    it('retorna 409 SKU_DUPLICATE si el SKU ya existe en el tenant', async () => {
      const res = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku: 'SKU-001', name: 'Duplicado', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SKU_DUPLICATE');
    });

    it('retorna 403 FORBIDDEN cuando un Operativo intenta crear', async () => {
      const res = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${operativoToken}`)
        .send({ sku: 'SKU-OP', name: 'No permitido', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('retorna 400 con datos inválidos (sku vacío)', async () => {
      const res = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku: '', name: 'Sin SKU', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/inventory-items', () => {
    it('lista artículos del tenant con meta paginación', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 20 });
      expect(typeof res.body.meta.total).toBe('number');
    });

    it('Operativo puede listar artículos', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${operativoToken}`);

      expect(res.status).toBe(200);
    });

    it('búsqueda por q filtra correctamente', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items?q=prueba')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('GET /api/v1/inventory-items/:id', () => {
    it('retorna el artículo por id', async () => {
      const res = await request(app)
        .get(`/api/v1/inventory-items/${itemId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(itemId);
    });

    it('retorna 404 para id inexistente', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
    });
  });

  describe('PUT /api/v1/inventory-items/:id', () => {
    it('actualiza nombre y umbrales', async () => {
      const res = await request(app)
        .put(`/api/v1/inventory-items/${itemId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Artículo actualizado', warningThreshold: 15, criticalThreshold: 8, safeThreshold: 30 });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Artículo actualizado');
      expect(res.body.data.warningThreshold).toBe(15);
    });

    it('retorna 403 cuando Operativo intenta actualizar', async () => {
      const res = await request(app)
        .put(`/api/v1/inventory-items/${itemId}`)
        .set('Authorization', `Bearer ${operativoToken}`)
        .send({ name: 'Intento' });

      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /api/v1/inventory-items/:id', () => {
    it('desactiva el artículo con isActive: false', async () => {
      const res = await request(app)
        .patch(`/api/v1/inventory-items/${itemId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.data.isActive).toBe(false);
    });

    it('retorna 403 cuando Operativo intenta desactivar', async () => {
      const res = await request(app)
        .patch(`/api/v1/inventory-items/${itemId}`)
        .set('Authorization', `Bearer ${operativoToken}`)
        .send({ isActive: false });

      expect(res.status).toBe(403);
    });
  });

  describe('Aislamiento de tenant (AC-4)', () => {
    it('SKU del Tenant A no interfiere con Tenant B', async () => {
      // Register Tenant B
      const emailB = `inv-b-${Date.now()}@example.com`;
      const regB = await request(app)
        .post('/api/v1/auth/register')
        .send({ tenantName: 'Tenant B', email: emailB, password });
      const tenantBId = regB.body.data.tenantId as string;

      const loginB = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: emailB, password });
      const tokenB = loginB.body.data.token as string;

      // Tenant B should be able to create the same SKU-001
      const res = await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sku: 'SKU-001', name: 'Artículo Tenant B', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });

      expect(res.status).toBe(201);

      // cleanup Tenant B
      await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantBId]);
      await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantBId]);
      await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantBId]);
      await pool.query('DELETE FROM tenants WHERE id = $1', [tenantBId]);
    });
  });
});

// ─── Stock Entries ────────────────────────────────────────────────────────────

describe('POST /api/v1/inventory-items/entries', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;
  let itemId: string;
  let itemId2: string;

  const adminEmail = `entry-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Entry Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `entry-op-${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });
    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    const item1 = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'ENTRY-001', name: 'Artículo Entrada 1', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20 });
    itemId = item1.body.data.id as string;

    const item2 = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'ENTRY-002', name: 'Artículo Entrada 2', warningThreshold: 8, criticalThreshold: 3, safeThreshold: 15 });
    itemId2 = item2.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('registra entrada de 1 artículo → HTTP 201, stock incrementado, audit_log creado', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId, quantity: 50 }] });

    expect(res.status).toBe(201);
    expect(res.body.data).toHaveProperty('entryId');
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].delta).toBe(50);
    expect(res.body.data.items[0].previousQty).toBe(0);
    expect(res.body.data.items[0].newQty).toBe(50);

    // verificar stock en DB
    const check = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(check.body.data.quantity).toBe(50);

    // verificar audit_log
    const auditRow = await pool.query(
      `SELECT * FROM audit_log WHERE id = $1 AND tenant_id = $2`,
      [res.body.data.entryId as string, tenantId],
    );
    expect(auditRow.rows).toHaveLength(1);
    expect(auditRow.rows[0].action).toBe('stock_entry');
  });

  it('registra entrada de múltiples artículos → todos los stocks incrementados', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId, quantity: 10 }, { itemId: itemId2, quantity: 25 }] });

    expect(res.status).toBe(201);
    expect(res.body.data.items).toHaveLength(2);

    const check2 = await request(app)
      .get(`/api/v1/inventory-items/${itemId2}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(check2.body.data.quantity).toBe(25);
  });

  it('operativo puede registrar entrada → HTTP 201', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send({ items: [{ itemId, quantity: 5 }] });

    expect(res.status).toBe(201);
  });

  it('quantity: 0 → HTTP 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId, quantity: 0 }] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lista vacía → HTTP 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('itemId de otro tenant → HTTP 404 ITEM_NOT_FOUND', async () => {
    // Crear tenant B con un artículo
    const emailB = `entry-b-${Date.now()}@example.com`;
    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Entry Tenant B', email: emailB, password });
    const tenantBId = regB.body.data.tenantId as string;
    const loginB = await request(app).post('/api/v1/auth/login').send({ email: emailB, password });
    const tokenB = loginB.body.data.token as string;

    const itemB = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ sku: 'B-001', name: 'Artículo B', warningThreshold: 5, criticalThreshold: 2, safeThreshold: 10 });
    const itemBId = itemB.body.data.id as string;

    // Tenant A intenta hacer entrada con artículo de Tenant B
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: itemBId, quantity: 10 }] });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ITEM_NOT_FOUND');

    // cleanup B
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantBId]);
    await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantBId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantBId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantBId]);
  });

  it('sin token → HTTP 401', async () => {
    const res = await request(app)
      .post('/api/v1/inventory-items/entries')
      .send({ items: [{ itemId, quantity: 1 }] });

    expect(res.status).toBe(401);
  });
});

// ─── AlertService — evaluateAlertStatus ──────────────────────────────────────

describe('AlertService — evaluateAlertStatus', () => {
  it('stock <= criticalThreshold → critical', () => {
    expect(evaluateAlertStatus(3, 10, 5)).toBe('critical');
  });

  it('stock == criticalThreshold → critical (inclusive)', () => {
    expect(evaluateAlertStatus(5, 10, 5)).toBe('critical');
  });

  it('stock entre critical y warning → warning', () => {
    expect(evaluateAlertStatus(7, 10, 5)).toBe('warning');
  });

  it('stock == warningThreshold → warning (inclusive)', () => {
    expect(evaluateAlertStatus(10, 10, 5)).toBe('warning');
  });

  it('stock > warningThreshold → null', () => {
    expect(evaluateAlertStatus(15, 10, 5)).toBeNull();
  });
});

// ─── AlertService — integración con stock entries ────────────────────────────

describe('AlertService — integración con stock entries', () => {
  let adminToken: string;
  let tenantId: string;
  let alertItemId: string;

  const adminEmail = `alert-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Alert Test Tenant', email: adminEmail, password });
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Crear artículo con stock 0 (warningThreshold: 10, criticalThreshold: 5)
    const item = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'ALERT-001', name: 'Artículo Alerta', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20, quantity: 0 });
    alertItemId = item.body.data.id as string;

    // Forzar alert_status = 'critical' directamente en BD para simular descuento previo
    await pool.query(
      `UPDATE inventory_items SET alert_status = 'critical' WHERE id = $1 AND tenant_id = $2`,
      [alertItemId, tenantId],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  });

  it('GET /api/v1/inventory-items/:id retorna alertStatus en la respuesta', async () => {
    const res = await request(app)
      .get(`/api/v1/inventory-items/${alertItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('alertStatus');
    expect(res.body.data.alertStatus).toBe('critical');
  });

  it('entrada que eleva stock sobre todos los umbrales limpia alertStatus a null', async () => {
    // Registrar entrada que sube stock a 20 (> warningThreshold 10)
    const entryRes = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: alertItemId, quantity: 20 }] });

    expect(entryRes.status).toBe(201);

    const check = await request(app)
      .get(`/api/v1/inventory-items/${alertItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(check.body.data.quantity).toBe(20);
    expect(check.body.data.alertStatus).toBeNull();
  });

  it('entrada que deja stock en zona warning establece alertStatus warning', async () => {
    // Crear artículo nuevo con alert_status = critical y stock = 3
    const item2 = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'ALERT-002', name: 'Artículo Alerta 2', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 20, quantity: 3 });
    const item2Id = item2.body.data.id as string;

    await pool.query(
      `UPDATE inventory_items SET alert_status = 'critical' WHERE id = $1 AND tenant_id = $2`,
      [item2Id, tenantId],
    );

    // Entrada de 5 unidades lleva stock de 3 → 8 (entre critical=5 y warning=10 → warning)
    const entryRes = await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: item2Id, quantity: 5 }] });

    expect(entryRes.status).toBe(201);

    const check = await request(app)
      .get(`/api/v1/inventory-items/${item2Id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(check.body.data.quantity).toBe(8);
    expect(check.body.data.alertStatus).toBe('warning');
  });
});
