import { describe, it, expect, afterAll, beforeAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import pg from 'pg';

// Mock email-queue.service before importing app so fire-and-forget uses the mock
vi.mock('../src/services/email-queue.service.js', () => ({
  emailQueueService: {
    enqueueEmail: vi.fn().mockResolvedValue(undefined),
  },
}));

import { emailQueueService } from '../src/services/email-queue.service.js';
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

describe('Stock Critical Alerts — Email al equipo interno', () => {
  let superAdminToken: string;
  let tenantId: string;
  let itemId: string;
  let itemSku: string;
  let itemName: string;
  let adminEmail: string;
  let superAdminEmail: string;

  const password = 'SecurePass99';

  beforeAll(async () => {
    const ts = Date.now();
    superAdminEmail = `crit-super-${ts}@example.com`;
    adminEmail = `crit-admin-${ts}@example.com`;
    itemSku = `SKU-CRIT-${ts}`;
    itemName = 'Artículo Test Crítico';

    // Registrar tenant (crea super_admin con email)
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Critical Alert Tenant', email: superAdminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password });
    superAdminToken = loginRes.body.data.token as string;

    // Crear un segundo usuario con rol admin
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    // Crear artículo con warningThreshold=10, criticalThreshold=5
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        sku: itemSku,
        name: itemName,
        warningThreshold: 10,
        criticalThreshold: 5,
        safeThreshold: 15,
      });
    expect(invRes.status).toBe(201);
    itemId = invRes.body.data.id as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  beforeEach(() => {
    vi.mocked(emailQueueService.enqueueEmail).mockClear();
  });

  // ── Helpers ───────────────────────────────────────────────────────────────

  async function setStockTo(qty: number): Promise<void> {
    const getRes = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    const current = getRes.body.data.quantity as number;
    if (qty > current) {
      await request(app)
        .post('/api/v1/inventory-items/entries')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ items: [{ itemId, quantity: qty - current }] });
    }
  }

  // Crea una tarjeta manual y la mueve a done para consumir stock.
  // Las tarjetas manuales se crean en estado 'new'; las transiciones válidas son: new→todo→done
  async function createCardAndMoveToDone(quantity: number): Promise<void> {
    const cardRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ items: [{ name: itemName, quantity, itemId }] });
    expect(cardRes.status).toBe(201);
    const cardId = cardRes.body.data.id as string;

    // new → todo
    const toTodo = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'todo' });
    expect(toTodo.status).toBe(200);

    // todo → done (descuenta stock)
    const toDone = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'done' });
    expect(toDone.status).toBe(200);
  }

  // ── Test 1 (AC-1 + AC-5): Cruce de umbral crítico → correos a admin y super_admin ──

  it('AC-1+AC-5: cruzar umbral crítico encola correo a todos los admins del tenant', async () => {
    // Stock = 20 (por encima de cualquier umbral)
    await setStockTo(20);
    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Bajar stock a 4 (< criticalThreshold=5): consumir 16 unidades
    await createCardAndMoveToDone(16);

    // Esperar fire-and-forget
    await new Promise(resolve => setTimeout(resolve, 150));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    // Deben haberse encolado 2 correos: uno para adminEmail, uno para superAdminEmail
    expect(enqueueSpy).toHaveBeenCalledTimes(2);

    const calledTos = enqueueSpy.mock.calls.map(call => call[0]!.to).sort();
    expect(calledTos).toContain(adminEmail);
    expect(calledTos).toContain(superAdminEmail);

    // Verificar asunto y ausencia de orderId
    for (const call of enqueueSpy.mock.calls) {
      expect(call[0]!.subject).toContain('Stock crítico');
      expect(call[0]!.subject).toContain(itemName);
      expect(call[0]!.subject).toContain(itemSku);
      expect(call[0]!.orderId).toBeUndefined();
    }
  });

  // ── Test 2 (AC-2): Artículo ya en critical → no duplicar correo ──────────

  it('AC-2: artículo ya en critical no genera correo adicional al bajar más stock', async () => {
    // Verificar que el stock sigue en critical tras el test anterior
    const getRes = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getRes.body.data.alertStatus).toBe('critical');
    const currentQty = getRes.body.data.quantity as number;
    expect(currentQty).toBeGreaterThanOrEqual(1);

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Consumir 1 unidad más (sigue en critical)
    await createCardAndMoveToDone(1);

    await new Promise(resolve => setTimeout(resolve, 150));

    // No debe encolar correo porque el artículo ya estaba en critical
    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();
  });

  // ── Test 3 (AC-3): Resolución de alerta → NO encolar correo de resolución ─

  it('AC-3: resolver alerta (stock sube) no encola correo', async () => {
    // Asegurar que el artículo está en critical (ya debería estarlo tras tests anteriores)
    const getResBefore = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getResBefore.body.data.alertStatus).toBe('critical');

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Subir stock por encima de ambos umbrales (critical=5, warning=10 → subir a 20)
    await setStockTo(20);

    await new Promise(resolve => setTimeout(resolve, 150));

    // No debe encolar correo de resolución
    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();

    // Verificar que el alertStatus fue resuelto
    const getResAfter = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getResAfter.body.data.alertStatus).toBeNull();
  });

  // ── Test 4 (AC-6): Zona warning (no critical) → no encolar correo ─────────

  it('AC-6: cruzar umbral warning pero no critical no encola correo', async () => {
    // Asegurar stock = 20 (por encima de warningThreshold=10)
    await setStockTo(20);
    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Bajar stock a 8 (entre warning=10 y critical=5 → zona warning): consumir 12 unidades
    await createCardAndMoveToDone(12);

    await new Promise(resolve => setTimeout(resolve, 150));

    // No debe encolar correo (solo es warning, no critical)
    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();

    // Verificar alertStatus = warning
    const getRes = await request(app)
      .get(`/api/v1/inventory-items/${itemId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getRes.body.data.alertStatus).toBe('warning');
  });

  // ── Test 5 (AC-4): Tenant sin admins con email → no encolar correo ────────

  it('AC-4: tenant sin admins con email no encola correo y completa la operación', async () => {
    const ts2 = Date.now();
    const noEmailAdmin = `crit-noemail-${ts2}@example.com`;
    const pw = 'SecurePass99';
    let noEmailTenantId: string;
    let noEmailAdminToken: string;
    let noEmailItemId: string;

    // Registrar tenant separado
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'No Email Tenant', email: noEmailAdmin, password: pw });
    expect(regRes.status).toBe(201);
    noEmailTenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: noEmailAdmin, password: pw });
    noEmailAdminToken = loginRes.body.data.token as string;

    // Crear artículo en este tenant
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${noEmailAdminToken}`)
      .send({ sku: `SKU-NOEMAIL-${ts2}`, name: 'Ítem Sin Email', warningThreshold: 10, criticalThreshold: 5, safeThreshold: 15 });
    expect(invRes.status).toBe(201);
    noEmailItemId = invRes.body.data.id as string;

    // Dar stock inicial de 20
    await request(app)
      .post('/api/v1/inventory-items/entries')
      .set('Authorization', `Bearer ${noEmailAdminToken}`)
      .send({ items: [{ itemId: noEmailItemId, quantity: 20 }] });

    // Forzar email vacío en el super_admin del nuevo tenant (único usuario en el tenant)
    await pool.query("UPDATE users SET email = '' WHERE tenant_id = $1", [noEmailTenantId]);

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Crear tarjeta y mover a done para consumir 16 unidades (20 → 4 < critical=5)
    const cardRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${noEmailAdminToken}`)
      .send({ items: [{ name: 'Ítem Sin Email', quantity: 16, itemId: noEmailItemId }] });
    expect(cardRes.status).toBe(201);
    const cardId = cardRes.body.data.id as string;

    await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${noEmailAdminToken}`)
      .send({ status: 'todo' });

    const doneRes = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${noEmailAdminToken}`)
      .send({ status: 'done' });
    expect(doneRes.status).toBe(200);

    await new Promise(resolve => setTimeout(resolve, 150));

    // No debe haber correos (ningún admin tiene email real)
    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();

    // Limpiar tenant secundario
    await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [noEmailTenantId]);
    await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [noEmailTenantId]);
    await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [noEmailTenantId]);
    await pool.query('DELETE FROM users WHERE tenant_id = $1', [noEmailTenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [noEmailTenantId]);
  });
});
