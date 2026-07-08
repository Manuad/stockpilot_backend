import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import pg from 'pg';

// Mock Redis publish before importing app so notification.service uses the mock
vi.mock('../src/config/redis.js', () => ({
  redis: {
    publish: vi.fn().mockResolvedValue(1),
    on: vi.fn(),
  },
}));

// Mock sse.service subscriber so it doesn't try to connect to Redis in tests
vi.mock('../src/services/sse.service.js', () => ({
  sseService: {
    addClient: vi.fn().mockResolvedValue(() => { /* noop remove */ }),
  },
}));

// Mock email-queue.service to suppress fire-and-forget emails
vi.mock('../src/services/email-queue.service.js', () => ({
  emailQueueService: {
    enqueueEmail: vi.fn().mockResolvedValue(undefined),
  },
}));

import { app } from '../src/app.js';
import { redis } from '../src/config/redis.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM notifications WHERE tenant_id = $1', [tenantId]);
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

describe('SSE Notifications — integración', () => {
  let adminToken: string;
  let tenantId: string;
  let clientId: string;
  let b2bToken: string;
  let itemSku: string;

  const adminEmail = `sse-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const ts = Date.now();
    itemSku = `SKU-SSE-${ts}`;

    // 1. Registrar tenant
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'SSE Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    // 2. Login admin
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    // 3. Crear cliente externo
    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cliente SSE Test', rfc: 'SSEX010101AA1' });
    expect(clientRes.status).toBe(201);
    clientId = clientRes.body.data.id as string;

    // 4. Generar token B2B
    const tokenRes = await request(app)
      .post(`/api/v1/clients/${clientId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tokenRes.status).toBe(201);
    b2bToken = tokenRes.body.data.token as string;

    // 5. Crear artículo con stock bajo para forzar bloqueo (quantity 0 → todo pedido queda bloqueado)
    const itemRes = await request(app)
      .post('/api/v1/inventory-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: itemSku, name: 'Artículo SSE', quantity: 0, warningThreshold: 5, criticalThreshold: 2, safeThreshold: 0 });
    expect(itemRes.status).toBe(201);
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  // ─── AC-2: Autenticación del endpoint SSE ───────────────────────────────────

  it('GET /sse sin token responde 401', async () => {
    const res = await request(app).get('/api/v1/notifications/sse');
    expect(res.status).toBe(401);
  });

  it('GET /sse con token inválido responde 401', async () => {
    const res = await request(app).get('/api/v1/notifications/sse?token=invalid.token.here');
    expect(res.status).toBe(401);
  });

  it('GET /sse con token válido de admin responde 200 text/event-stream', async () => {
    // SSE mantiene la conexión abierta; usamos http.get directo para verificar headers y cerrar
    await new Promise<void>((resolve, reject) => {
      const server = (app as { address?: () => unknown }).address?.();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const http = require('http') as typeof import('http');
      // Bind a ephemeral server to get the port
      const srv = http.createServer(app).listen(0, () => {
        const port = (srv.address() as { port: number }).port;
        const req = http.get(
          `http://127.0.0.1:${port}/api/v1/notifications/sse?token=${encodeURIComponent(adminToken)}`,
          (res) => {
            expect(res.statusCode).toBe(200);
            expect(res.headers['content-type']).toMatch(/text\/event-stream/);
            req.destroy();
            srv.close(() => resolve());
          },
        );
        req.on('error', (err) => { srv.close(() => reject(err)); });
      });
    });
  });

  // ─── AC-1: Publicación en Redis al crear pedido bloqueado ────────────────────

  it('crear pedido B2B bloqueado llama a redis.publish con el evento correcto', async () => {
    const publishMock = vi.mocked(redis.publish);
    publishMock.mockClear();

    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${b2bToken}`)
      .send({ items: [{ sku: itemSku, quantity: 5 }] });

    expect(res.status).toBe(201);
    // Fire-and-forget: esperar a que el async se propague
    await new Promise(r => setTimeout(r, 150));

    expect(publishMock).toHaveBeenCalledOnce();
    const [channel, message] = publishMock.mock.calls[0] as [string, string];
    expect(channel).toBe(`sse:${tenantId}`);
    const parsed = JSON.parse(message) as { type: string; clientName: string };
    expect(parsed.type).toBe('order_blocked');
    expect(parsed.clientName).toBe('Cliente SSE Test');
  });

  it('crear pedido bloqueado guarda la notificación en la tabla notifications', async () => {
    const res = await pool.query(
      'SELECT * FROM notifications WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
      [tenantId],
    );
    expect(res.rows.length).toBeGreaterThan(0);
    const row = res.rows[0] as { type: string; payload: { clientName: string } };
    expect(row.type).toBe('order_blocked');
    expect(row.payload.clientName).toBe('Cliente SSE Test');
  });

  // ─── AC-6: REST GET /notifications ─────────────────────────────────────────

  it('GET /notifications sin auth responde 401', async () => {
    const res = await request(app).get('/api/v1/notifications');
    expect(res.status).toBe(401);
  });

  it('GET /notifications con auth devuelve array de notificaciones', async () => {
    const res = await request(app)
      .get('/api/v1/notifications?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  // ─── AC-7: REST PATCH /notifications/:id/read ──────────────────────────────

  it('PATCH /notifications/:id/read marca la notificación como leída', async () => {
    const listRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${adminToken}`);
    const notifications = listRes.body.data as Array<{ id: string; readAt: string | null }>;
    const unread = notifications.find(n => !n.readAt);
    expect(unread).toBeDefined();

    const patchRes = await request(app)
      .patch(`/api/v1/notifications/${unread!.id}/read`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.id).toBe(unread!.id);
    expect(patchRes.body.data.readAt).not.toBeNull();
  });

  it('PATCH /notifications/nonexistent-id/read responde 404', async () => {
    const res = await request(app)
      .patch('/api/v1/notifications/00000000-0000-0000-0000-000000000000/read')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });
});
