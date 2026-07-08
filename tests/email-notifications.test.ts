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
    await request(app)
      .patch(`/api/v1/kanban-cards/${cardId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'todo' });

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
