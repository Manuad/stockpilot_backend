import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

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

const CSV_HEADER = 'sku,name,description,quantity,warning_threshold,critical_threshold,safe_threshold\n';
const CSV_HEADER_PRICES = 'sku,name,description,quantity,warning_threshold,critical_threshold,safe_threshold,price,cost\n';

function csvRow(sku: string, name: string, qty = 10, wt = 5, ct = 2, st = 15, desc = '') {
  return `${sku},${name},${desc},${qty},${wt},${ct},${st}\n`;
}

function csvRowPriced(sku: string, name: string, price: number, cost: number, qty = 10, wt = 5, ct = 2, st = 15) {
  return `${sku},${name},,${qty},${wt},${ct},${st},${price},${cost}\n`;
}

describe('Import — Bulk Catalog Import', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const adminEmail = `imp-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Import Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `imp-op-${Date.now()}@example.com`;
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

  // --- Template ---
  describe('GET /api/v1/inventory-items/import/template', () => {
    it('retorna CSV con las columnas esperadas incluyendo price y cost', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items/import/template')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text).toContain('price');
      expect(res.text).toContain('cost');
    });

    it('retorna 403 para operativo', async () => {
      const res = await request(app)
        .get('/api/v1/inventory-items/import/template')
        .set('Authorization', `Bearer ${operativoToken}`);
      expect(res.status).toBe(403);
    });
  });

  // --- Preview ---
  describe('POST /api/v1/inventory-items/import/preview', () => {
    it('retorna preview con newCount y existingCount correctos para CSV válido', async () => {
      const csv = CSV_HEADER + csvRow('SKU-PREV-001', 'Artículo Preview');
      const res = await request(app)
        .post('/api/v1/inventory-items/import/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.newCount).toBe(1);
      expect(res.body.data.existingCount).toBe(0);
      expect(res.body.data.errors).toHaveLength(0);
    });

    it('reporta error en fila con warning_threshold no numérico', async () => {
      const csv = CSV_HEADER + 'SKU-ERR-001,Art Err,,10,no-es-numero,2,15\n';
      const res = await request(app)
        .post('/api/v1/inventory-items/import/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.errors).toHaveLength(1);
      expect(res.body.data.errors[0].row).toBe(2);
    });

    it('retorna 403 para operativo', async () => {
      const csv = CSV_HEADER + csvRow('SKU-OP', 'Art');
      const res = await request(app)
        .post('/api/v1/inventory-items/import/preview')
        .set('Authorization', `Bearer ${operativoToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(403);
    });

    it('retorna 401 sin token', async () => {
      const csv = CSV_HEADER + csvRow('SKU-NO-AUTH', 'Art');
      const res = await request(app)
        .post('/api/v1/inventory-items/import/preview')
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(401);
    });
  });

  // --- Import ---
  describe('POST /api/v1/inventory-items/import', () => {
    it('importa SKU nuevo y lo crea en BD con audit_log bulk_import', async () => {
      const sku = `SKU-IMP-${Date.now()}`;
      const csv = CSV_HEADER + csvRow(sku, 'Artículo Importado', 10, 5, 2, 15);
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(1);
      expect(res.body.data.updated).toBe(0);
      expect(res.body.data.errors).toBe(0);

      // Verificar en BD
      const { rows } = await pool.query<{ quantity: number }>(
        'SELECT quantity FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      expect(rows[0]?.quantity).toBe(10);

      // Verificar audit_log
      const auditRes = await pool.query<{ action: string; payload: Record<string, unknown> }>(
        "SELECT action, payload FROM audit_log WHERE tenant_id = $1 AND action = 'bulk_import' ORDER BY created_at DESC LIMIT 1",
        [tenantId],
      );
      expect(auditRes.rows[0]?.action).toBe('bulk_import');
      expect(auditRes.rows[0]?.payload).toMatchObject({ created: 1, updated: 0, errors: 0 });
    });

    it('sobrescribe artículo existente incluyendo quantity', async () => {
      const sku = `SKU-UPD-${Date.now()}`;
      // Crear primero
      await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku, name: 'Original', warningThreshold: 5, criticalThreshold: 2, safeThreshold: 15, quantity: 50 });

      // Importar con quantity diferente
      const csv = CSV_HEADER + csvRow(sku, 'Actualizado', 99, 10, 3, 20);
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(0);
      expect(res.body.data.updated).toBe(1);

      const { rows } = await pool.query<{ quantity: number; name: string }>(
        'SELECT quantity, name FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      expect(rows[0]?.quantity).toBe(99);
      expect(rows[0]?.name).toBe('Actualizado');
    });

    it('omite fila con error sin afectar filas válidas', async () => {
      const skuGood = `SKU-GOOD-${Date.now()}`;
      const csv = CSV_HEADER
        + `${skuGood},Art Bueno,,10,5,2,15\n`
        + `SKU-BAD-${Date.now()},Art Malo,,10,NO_NUM,2,15\n`;
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(1);
      expect(res.body.data.errors).toBe(1);
      expect(res.body.data.errorReport).toHaveLength(1);
      expect(res.body.data.errorReport[0].row).toBe(3);
    });

    it('retorna 403 para operativo', async () => {
      const csv = CSV_HEADER + csvRow('SKU-OP2', 'Art');
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${operativoToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(403);
    });

    it('retorna 401 sin token', async () => {
      const csv = CSV_HEADER + csvRow('SKU-NOAUTH2', 'Art');
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(401);
    });

    it('retorna 400 INVALID_FILE_TYPE para tipo de archivo incorrecto', async () => {
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('plain text'), { filename: 'test.txt', contentType: 'text/plain' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
    });

    it('importa price y cost cuando se incluyen en el CSV', async () => {
      const sku = `SKU-PRICE-${Date.now()}`;
      const csv = CSV_HEADER_PRICES + csvRowPriced(sku, 'Artículo con Precio', 150.00, 90.00);
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(1);

      const { rows } = await pool.query<{ price: string; cost: string }>(
        'SELECT price, cost FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      expect(parseFloat(rows[0]!.price)).toBe(150.00);
      expect(parseFloat(rows[0]!.cost)).toBe(90.00);
    });

    it('actualiza price y cost en artículo existente al reimportar', async () => {
      const sku = `SKU-UPRICE-${Date.now()}`;
      // Crear artículo sin precio
      await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku, name: 'Sin Precio', warningThreshold: 5, criticalThreshold: 2, safeThreshold: 15 });

      // Reimportar con price y cost
      const csv = CSV_HEADER_PRICES + csvRowPriced(sku, 'Con Precio', 200.00, 120.00);
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.updated).toBe(1);

      const { rows } = await pool.query<{ price: string; cost: string }>(
        'SELECT price, cost FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      expect(parseFloat(rows[0]!.price)).toBe(200.00);
      expect(parseFloat(rows[0]!.cost)).toBe(120.00);
    });

    it('price y cost omitidos o vacíos no sobreescriben valores existentes', async () => {
      const sku = `SKU-NOOVER-${Date.now()}`;
      // Crear con precio
      await request(app)
        .post('/api/v1/inventory-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku, name: 'Con Precio', warningThreshold: 5, criticalThreshold: 2, safeThreshold: 15, price: 99.00, cost: 55.00 });

      // Reimportar SIN price/cost (CSV básico sin columnas price/cost)
      const csv = CSV_HEADER + csvRow(sku, 'Actualizado Sin Precio', 20);
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), { filename: 'test.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.updated).toBe(1);

      const { rows } = await pool.query<{ price: string; cost: string; name: string }>(
        'SELECT price, cost, name FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      // name debe haberse actualizado
      expect(rows[0]!.name).toBe('Actualizado Sin Precio');
      // price y cost NO deben haber cambiado
      expect(parseFloat(rows[0]!.price)).toBe(99.00);
      expect(parseFloat(rows[0]!.cost)).toBe(55.00);
    });

    it('retorna 413 para archivo que excede 5MB', async () => {
      const bigBuffer = Buffer.alloc(6 * 1024 * 1024, 'x');
      const res = await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', bigBuffer, { filename: 'big.csv', contentType: 'text/csv' });
      // multer returns 413 or Express error handler may return 400; accept either
      expect([400, 413]).toContain(res.status);
    });

    it('verifica preview muestra existingCount=1 después de primera importación', async () => {
      const sku = `SKU-EXIST-${Date.now()}`;
      // Import first
      const csv1 = CSV_HEADER + csvRow(sku, 'Art Exist', 10, 5, 2, 15);
      await request(app)
        .post('/api/v1/inventory-items/import')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv1), { filename: 'f.csv', contentType: 'text/csv' });

      // Preview with same SKU
      const res = await request(app)
        .post('/api/v1/inventory-items/import/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv1), { filename: 'f.csv', contentType: 'text/csv' });
      expect(res.status).toBe(200);
      expect(res.body.data.existingCount).toBe(1);
      expect(res.body.data.newCount).toBe(0);
    });
  });
});
