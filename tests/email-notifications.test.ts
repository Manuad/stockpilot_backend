import { describe, it, expect, afterAll, beforeAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import {
  composeOrderCreatedEmail,
  composeStatusChangedEmail,
  composeQuoteEmail,
} from '../src/services/email-composer.js';

// ── Tests unitarios de composers ─────────────────────────────────────────────

describe('composeOrderCreatedEmail — unit', () => {
  it('incluye precio unitario por artículo cuando se proporciona unitPriceAfterDiscount', () => {
    const { body } = composeOrderCreatedEmail('ORD-001', 'Mi Empresa', [
      { name: 'Tornillo M8', quantity: 10, unitPriceAfterDiscount: 2.50 },
    ]);
    expect(body).toContain('$2.50');
  });

  it('incluye línea Total cuando unitPriceAfterDiscount > 0', () => {
    const { body } = composeOrderCreatedEmail('ORD-001', 'Mi Empresa', [
      { name: 'Tornillo M8', quantity: 10, unitPriceAfterDiscount: 2.50 },
      { name: 'Tuerca M8', quantity: 5, unitPriceAfterDiscount: 1.00 },
    ]);
    // 10*2.50 + 5*1.00 = 30.00
    expect(body).toContain('Total');
    expect(body).toContain('$30.00');
  });

  it('omite precio y total cuando unitPriceAfterDiscount es 0 o ausente', () => {
    const { body } = composeOrderCreatedEmail('ORD-002', 'Mi Empresa', [
      { name: 'Artículo sin precio', quantity: 3 },
    ]);
    expect(body).not.toContain('class="total-row"');
    expect(body).not.toContain('Subtotal');
  });

  it('mantiene la nota de ajuste de stock junto con precios', () => {
    const { body } = composeOrderCreatedEmail('ORD-003', 'Mi Empresa', [
      { name: 'Artículo', quantity: 2, requestedQuantity: 5, unitPriceAfterDiscount: 10.00 },
    ]);
    expect(body).toContain('ajustados');
    expect(body).toContain('$20.00');
  });
});

describe('composeStatusChangedEmail — unit', () => {
  it('incluye precio unitario por artículo cuando unitPriceAfterDiscount > 0', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget', quantity: 4, unitPriceAfterDiscount: 15.75 },
    ]);
    expect(body).toContain('$15.75');
  });

  it('incluye Total cuando hay precios disponibles', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget A', quantity: 2, unitPriceAfterDiscount: 10.00 },
      { name: 'Widget B', quantity: 3, unitPriceAfterDiscount: 5.00 },
    ]);
    // 2*10 + 3*5 = 35.00
    expect(body).toContain('Total');
    expect(body).toContain('$35.00');
  });

  it('omite precio y total cuando ítems no tienen precio', () => {
    const { body } = composeStatusChangedEmail('ORD-011', 'todo', [
      { name: 'Artículo sin precio', quantity: 1 },
    ]);
    expect(body).not.toContain('class="total-row"');
    expect(body).not.toContain('Subtotal');
  });
});

describe('composeQuoteEmail — unit', () => {
  it('incluye Total cuando los ítems tienen precio', () => {
    const { body } = composeQuoteEmail('COT-001', 'Mi Empresa', [
      { name: 'Producto A', quantity: 3, unitPriceAfterDiscount: 20.00 },
      { name: 'Producto B', quantity: 1, unitPriceAfterDiscount: 50.00 },
    ]);
    // 3*20 + 1*50 = 110.00
    expect(body).toContain('Total');
    expect(body).toContain('$110.00');
  });

  it('omite Total cuando ningún ítem tiene precio', () => {
    const { body } = composeQuoteEmail('COT-002', 'Mi Empresa', [
      { name: 'Producto sin precio', quantity: 2 },
    ]);
    expect(body).not.toContain('class="total-row"');
  });

  it('usa unitPrice como fallback cuando no hay unitPriceAfterDiscount', () => {
    const { body } = composeQuoteEmail('COT-003', 'Mi Empresa', [
      { name: 'Producto', quantity: 2, unitPrice: 30.00 },
    ]);
    expect(body).toContain('Total');
    expect(body).toContain('$60.00');
  });
});

// ── Tests de formato HTML ─────────────────────────────────────────────────────

describe('composeOrderCreatedEmail — formato HTML', () => {
  it('es un documento HTML válido con estructura de email-card', () => {
    const { body } = composeOrderCreatedEmail('ORD-001', 'Mi Empresa', [
      { name: 'Tornillo M8', quantity: 10, unitPriceAfterDiscount: 2.50 },
    ]);
    expect(body).toContain('<!DOCTYPE html>');
    expect(body).toContain('class="email-card"');
    expect(body).toContain('StockPilot');
  });

  it('incluye número de orden en el body', () => {
    const { body } = composeOrderCreatedEmail('ORD-042', 'Mi Empresa', [
      { name: 'Item', quantity: 1 },
    ]);
    expect(body).toContain('#ORD-042');
  });

  it('tabla con encabezados Cant. y Subtotal cuando hay precios', () => {
    const { body } = composeOrderCreatedEmail('ORD-001', 'Mi Empresa', [
      { name: 'Tornillo M8', quantity: 10, unitPriceAfterDiscount: 2.50 },
    ]);
    expect(body).toContain('Cant.');
    expect(body).toContain('Subtotal');
    // subtotal = 10 * 2.50 = 25.00
    expect(body).toContain('$25.00');
  });

  it('sin columnas de precio cuando no hay precios', () => {
    const { body } = composeOrderCreatedEmail('ORD-002', 'Mi Empresa', [
      { name: 'Artículo sin precio', quantity: 3 },
    ]);
    expect(body).not.toContain('Cant.');
    expect(body).not.toContain('Subtotal');
    expect(body).toContain('Artículo sin precio');
    expect(body).toContain('>3<');
  });

  it('nota de ajuste visible cuando hay diferencia de cantidad', () => {
    const { body } = composeOrderCreatedEmail('ORD-003', 'Mi Empresa', [
      { name: 'Artículo', quantity: 2, requestedQuantity: 5 },
    ]);
    expect(body).toContain('alert-note');
    expect(body).toContain('ajustados');
  });

  it('escapa HTML en nombres de artículo', () => {
    const { body } = composeOrderCreatedEmail('ORD-005', 'Mi Empresa', [
      { name: '<script>alert(1)</script>', quantity: 1 },
    ]);
    expect(body).not.toContain('<script>');
    expect(body).toContain('&lt;script&gt;');
  });
});

describe('composeStatusChangedEmail — formato HTML', () => {
  it('es un documento HTML con badge de estado', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget', quantity: 1 },
    ]);
    expect(body).toContain('<!DOCTYPE html>');
    expect(body).toContain('class="badge"');
    expect(body).toContain('Entregado');
  });

  it('badge con color verde para done', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget', quantity: 1 },
    ]);
    expect(body).toContain('#16A34A');
  });

  it('badge con color rojo para canceled', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'canceled', [
      { name: 'Widget', quantity: 1 },
    ]);
    expect(body).toContain('#DC2626');
  });

  it('mensaje contextual para done', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget', quantity: 1 },
    ]);
    expect(body).toContain('entregado exitosamente');
  });

  it('mensaje contextual para canceled', () => {
    const { body } = composeStatusChangedEmail('ORD-011', 'canceled', [
      { name: 'Widget', quantity: 1 },
    ]);
    expect(body).toContain('cancelado');
  });

  it('tabla con Subtotal cuando hay precios', () => {
    const { body } = composeStatusChangedEmail('ORD-010', 'done', [
      { name: 'Widget', quantity: 4, unitPriceAfterDiscount: 15.75 },
    ]);
    expect(body).toContain('Subtotal');
    // 4 * 15.75 = 63.00
    expect(body).toContain('$63.00');
  });
});

describe('composeQuoteEmail — formato HTML', () => {
  it('es un documento HTML con número de cotización', () => {
    const { body } = composeQuoteEmail('COT-018', 'Mi Empresa', [
      { name: 'Producto', quantity: 1, unitPriceAfterDiscount: 10.00 },
    ]);
    expect(body).toContain('<!DOCTYPE html>');
    expect(body).toContain('#COT-018');
  });

  it('tabla con Subtotal y totales correctos', () => {
    const { body } = composeQuoteEmail('COT-001', 'Mi Empresa', [
      { name: 'Cable THW', quantity: 500, unitPriceAfterDiscount: 4.80 },
    ]);
    expect(body).toContain('Subtotal');
    // 500 * 4.80 = 2400.00
    expect(body).toContain('$2400.00');
  });

  it('incluye nombre del emisor', () => {
    const { body } = composeQuoteEmail('COT-001', 'Empresa XYZ', [
      { name: 'Producto', quantity: 1, unitPriceAfterDiscount: 10.00 },
    ]);
    expect(body).toContain('Empresa XYZ');
  });
});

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

describe('Email Notifications — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let clientWithEmailId: string;
  let clientNoEmailId: string;
  let b2bTokenWithEmail: string;
  let b2bTokenNoEmail: string;
  let itemSku: string;

  const adminEmail = `notif-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';
  const clientEmail = `cliente-externo-${Date.now()}@empresa.com`;

  beforeAll(async () => {
    // Registrar tenant
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Email Notif Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // Cliente externo CON email
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Con Email', rfc: 'CLCE010101AA1', email: clientEmail });
    expect(clientRes.status).toBe(201);
    clientWithEmailId = clientRes.body.data.id as string;

    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientWithEmailId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenRes.status).toBe(201);
    b2bTokenWithEmail = tokenRes.body.data.token as string;

    // Cliente externo SIN email
    const clientNoEmailRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente Sin Email', rfc: 'CLSE010101AA2' });
    expect(clientNoEmailRes.status).toBe(201);
    clientNoEmailId = clientNoEmailRes.body.data.id as string;

    const tokenNoEmailRes = await request(app)
      .post(`/api/v1/clients/${clientNoEmailId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenNoEmailRes.status).toBe(201);
    b2bTokenNoEmail = tokenNoEmailRes.body.data.token as string;

    // Artículo en inventario
    itemSku = `SKU-NOTIF-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: itemSku,
        name: 'Artículo Notif Test',
        quantity: 100,
        warningThreshold: 10,
        criticalThreshold: 5,
        safeThreshold: 2,
      });
    expect(invRes.status).toBe(201);
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  beforeEach(() => {
    vi.mocked(emailQueueService.enqueueEmail).mockClear();
  });

  // ── AC-1: Correo de confirmación al crear pedido B2B ──────────────────────

  it('AC-1: crea pedido B2B y encola correo de confirmación al cliente con email', async () => {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenWithEmail}`)
      .send({ items: [{ sku: itemSku, quantity: 5 }] });

    expect(res.status).toBe(201);
    const orderId = res.body.data.orderId as string;
    const orderNumber = res.body.data.orderNumber as string;

    // Esperar fire-and-forget
    await new Promise(resolve => setTimeout(resolve, 100));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    expect(enqueueSpy).toHaveBeenCalledOnce();
    expect(enqueueSpy).toHaveBeenCalledWith(expect.objectContaining({
      to: clientEmail,
      orderId,
      subject: expect.stringContaining(orderNumber),
    }));
    expect(enqueueSpy.mock.calls[0]![0]!.subject).toContain('recibido');
  });

  // ── AC-1b: Body del correo incluye precio y total ────────────────────────

  it('AC-1b: correo de pedido creado incluye precio unitario y total en body cuando ítem tiene precio', async () => {
    // Crear ítem con precio de lista (sin tier, se usa precio de lista con descuento 0)
    const pricedSku = `SKU-PRICE-${Date.now()}`;
    const invRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: pricedSku,
        name: 'Artículo con Precio',
        quantity: 50,
        warningThreshold: 5,
        criticalThreshold: 2,
        safeThreshold: 1,
        price: 30.00,
      });
    expect(invRes.status).toBe(201);

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Cliente sin tier: precio = price * (1 - 0/100) = 30.00; qty=3 → total=90.00
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenWithEmail}`)
      .send({ items: [{ sku: pricedSku, quantity: 3 }] });
    expect(res.status).toBe(201);

    await new Promise(resolve => setTimeout(resolve, 150));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    expect(enqueueSpy).toHaveBeenCalledOnce();
    const emailBody = enqueueSpy.mock.calls[0]![0]!.body as string;
    expect(emailBody).toContain('$30.00');
    expect(emailBody).toContain('Total');
    expect(emailBody).toContain('$90.00');
  });

  // ── AC-3: Descarte silencioso cuando cliente no tiene email ───────────────

  it('AC-3: crea pedido B2B sin encolar correo cuando cliente no tiene email', async () => {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenNoEmail}`)
      .send({ items: [{ sku: itemSku, quantity: 3 }] });

    expect(res.status).toBe(201);

    await new Promise(resolve => setTimeout(resolve, 100));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    expect(enqueueSpy).not.toHaveBeenCalled();
  });

  // ── AC-2: Correo al mover tarjeta B2B de estado ───────────────────────────

  it('AC-2: mover tarjeta B2B de new a todo encola correo con asunto "En preparación"', async () => {
    // Crear pedido B2B
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenWithEmail}`)
      .send({ items: [{ sku: itemSku, quantity: 2 }] });
    expect(orderRes.status).toBe(201);
    const cardId = orderRes.body.data.orderId as string;
    const orderNumber = orderRes.body.data.orderNumber as string;

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Mover de backlog a new (transición regular)
    const moveToNew = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' });
    expect(moveToNew.status).toBe(200);

    // Esperar a que el fire-and-forget de moveToNew se ejecute antes de limpiar el mock
    await new Promise(resolve => setTimeout(resolve, 100));
    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    // Mover de new a todo
    const moveToTodo = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });
    expect(moveToTodo.status).toBe(200);

    await new Promise(resolve => setTimeout(resolve, 100));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    expect(enqueueSpy).toHaveBeenCalledOnce();
    expect(enqueueSpy).toHaveBeenCalledWith(expect.objectContaining({
      to: clientEmail,
      orderId: cardId,
      subject: expect.stringContaining('En preparación'),
    }));
    expect(enqueueSpy.mock.calls[0]![0]!.subject).toContain(orderNumber);
  });

  // ── AC-5: Mover a done encola correo con asunto "Entregado" ──────────────

  it('AC-5: mover tarjeta B2B a done encola correo con asunto "Entregado"', async () => {
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenWithEmail}`)
      .send({ items: [{ sku: itemSku, quantity: 1 }] });
    expect(orderRes.status).toBe(201);
    const cardId = orderRes.body.data.orderId as string;
    const orderNumber = orderRes.body.data.orderNumber as string;

    // Pasar por las transiciones: backlog → new → todo
    await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' });
    await new Promise(resolve => setTimeout(resolve, 100));
    await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });
    // Esperar a que el fire-and-forget de todo se complete antes de limpiar
    await new Promise(resolve => setTimeout(resolve, 100));

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    const moveToDone = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'done' });
    expect(moveToDone.status).toBe(200);

    await new Promise(resolve => setTimeout(resolve, 100));

    const enqueueSpy = vi.mocked(emailQueueService.enqueueEmail);
    expect(enqueueSpy).toHaveBeenCalledOnce();
    expect(enqueueSpy).toHaveBeenCalledWith(expect.objectContaining({
      to: clientEmail,
      subject: expect.stringContaining('Entregado'),
    }));
    expect(enqueueSpy.mock.calls[0]![0]!.subject).toContain(orderNumber);
  });

  // ── AC-4: Tarjeta manual (sin externalClientId) no encola correo ──────────

  it('AC-4: mover tarjeta manual NO encola correo', async () => {
    // Crear tarjeta manual (sin externalClientId)
    const cardRes = await request(app)
      .post('/api/v1/kanban-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ name: 'Item Manual', quantity: 1 }] });
    expect(cardRes.status).toBe(201);
    const cardId = cardRes.body.data.id as string;

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    const moveRes = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });
    expect(moveRes.status).toBe(200);

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();
  });

  // ── AC-3: Mover tarjeta B2B de cliente sin email no encola correo ─────────

  it('AC-3: mover tarjeta B2B de cliente sin email NO encola correo y completa transición', async () => {
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bTokenNoEmail}`)
      .send({ items: [{ sku: itemSku, quantity: 2 }] });
    expect(orderRes.status).toBe(201);
    const cardId = orderRes.body.data.orderId as string;

    vi.mocked(emailQueueService.enqueueEmail).mockClear();

    const moveRes = await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' });
    expect(moveRes.status).toBe(200);

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(vi.mocked(emailQueueService.enqueueEmail)).not.toHaveBeenCalled();
  });
});
