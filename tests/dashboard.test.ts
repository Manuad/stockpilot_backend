import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM api_tokens WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM external_clients WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM inventory_items WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Dashboard — tenant sin datos ─────────────────────────────────────────────

describe('GET /api/v1/dashboard — tenant vacío', () => {
  let superAdminToken: string;
  let tenantId: string;

  const email = `dash-empty-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Dashboard Empty Tenant', email, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password });
    superAdminToken = loginRes.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna 200 con valores en cero para tenant sin datos', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      currentPeriod: { cardsDone: 0, itemsShipped: 0, activeClients: 0 },
      previousPeriod: { cardsDone: 0, itemsShipped: 0, activeClients: 0 },
      deltas: { cardsDone: 0, itemsShipped: 0, activeClients: 0 },
      topClients: [],
      deadStock: [],
      stockAlerts: [],
    });
  });
});

// ─── Dashboard — control de acceso ────────────────────────────────────────────

describe('GET /api/v1/dashboard — control de acceso', () => {
  let superAdminToken: string;
  let adminToken: string;
  let tenantId: string;

  const superEmail = `dash-rbac-super-${Date.now()}@example.com`;
  const adminEmail = `dash-rbac-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Dashboard RBAC Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    superAdminToken = loginRes.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna 200 para super_admin', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
  });

  it('retorna 403 para rol admin', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 401 sin token', async () => {
    const res = await request(app).get('/api/v1/dashboard');
    expect(res.status).toBe(401);
  });
});

// ─── Dashboard — con datos reales ─────────────────────────────────────────────

describe('GET /api/v1/dashboard — con datos', () => {
  let superAdminToken: string;
  let tenantId: string;

  const email = `dash-data-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Dashboard Data Tenant', email, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password });
    superAdminToken = loginRes.body.data.token as string;

    // Crear artículos de inventario con alertas
    await pool.query(
      `INSERT INTO inventory_items (id, tenant_id, sku, name, quantity, warning_threshold, critical_threshold, safe_threshold, alert_status)
       VALUES
         (gen_random_uuid(), $1, 'ITEM-001', 'Artículo Crítico', 2, 10, 5, 15, 'critical'),
         (gen_random_uuid(), $1, 'ITEM-002', 'Artículo Warning', 8, 10, 5, 15, 'warning'),
         (gen_random_uuid(), $1, 'ITEM-003', 'Artículo OK', 100, 10, 5, 15, NULL)`,
      [tenantId],
    );
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna alertas de stock activas sin incluir artículos sin alert_status', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const { stockAlerts } = res.body.data as { stockAlerts: Array<{ alertStatus: string }> };
    expect(stockAlerts.length).toBe(2);
    expect(stockAlerts.every(a => a.alertStatus === 'critical' || a.alertStatus === 'warning')).toBe(true);
    // critical debe estar primero
    expect(stockAlerts[0]!.alertStatus).toBe('critical');
  });

  it('retorna topClients con máximo 5 entradas', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.topClients.length).toBeLessThanOrEqual(5);
  });

  it('retorna estructura completa con los campos esperados', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toHaveProperty('currentPeriod');
    expect(data).toHaveProperty('previousPeriod');
    expect(data).toHaveProperty('deltas');
    expect(data).toHaveProperty('topClients');
    expect(data).toHaveProperty('deadStock');
    expect(data).toHaveProperty('stockAlerts');
    expect(data.currentPeriod).toHaveProperty('cardsDone');
    expect(data.currentPeriod).toHaveProperty('itemsShipped');
    expect(data.currentPeriod).toHaveProperty('activeClients');
  });
});

// ─── Admin Widgets ─────────────────────────────────────────────────────────────

describe('GET /api/v1/dashboard/admin-widgets — tenant vacío', () => {
  let adminToken: string;
  let tenantId: string;

  const superEmail = `aw-empty-super-${Date.now()}@example.com`;
  const adminEmail = `aw-empty-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'AdminWidget Empty Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    const superAdminToken = superLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna 200 con arrays vacíos para tenant sin datos', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      stockAlerts: [],
      backlogStale: [],
      inactiveTokenClients: [],
    });
  });
});

describe('GET /api/v1/dashboard/admin-widgets — con datos', () => {
  let superAdminToken: string;
  let adminToken: string;
  let tenantId: string;

  const superEmail = `aw-data-super-${Date.now()}@example.com`;
  const adminEmail = `aw-data-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'AdminWidget Data Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    superAdminToken = superLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    // Artículo con alertas
    await pool.query(
      `INSERT INTO inventory_items (id, tenant_id, sku, name, quantity, warning_threshold, critical_threshold, safe_threshold, alert_status)
       VALUES (gen_random_uuid(), $1, 'AWSKU-001', 'Item Crítico', 1, 10, 5, 15, 'critical')`,
      [tenantId],
    );

    // Tarjeta en backlog con más de 24h
    await pool.query(
      `INSERT INTO kanban_cards (id, tenant_id, status, origin, type, is_blocked, items, order_number, updated_at)
       VALUES (gen_random_uuid(), $1, 'backlog', 'manual', 'order', false, '[]', 'ORD-STALE-001', NOW() - INTERVAL '48 hours')`,
      [tenantId],
    );

    // Cliente externo con token activo sin pedidos recientes
    const clientRes = await pool.query<{ id: string }>(
      `INSERT INTO external_clients (id, tenant_id, name, rfc, is_active)
       VALUES (gen_random_uuid(), $1, 'Cliente Inactivo', 'RFC001', true)
       RETURNING id`,
      [tenantId],
    );
    const clientId = clientRes.rows[0]!.id;
    await pool.query(
      `INSERT INTO api_tokens (id, tenant_id, external_client_id, token_hash, status)
       VALUES (gen_random_uuid(), $1, $2, 'hash-test', 'active')`,
      [tenantId, clientId],
    );
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna stockAlerts con artículos en alerta', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.stockAlerts.length).toBeGreaterThan(0);
    expect(res.body.data.stockAlerts[0]).toHaveProperty('alertStatus');
  });

  it('retorna backlogStale con tarjetas >24h', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.backlogStale.length).toBeGreaterThan(0);
    const card = res.body.data.backlogStale[0] as { orderNumber: string; hoursStale: number };
    expect(card.orderNumber).toBe('ORD-STALE-001');
    expect(card.hoursStale).toBeGreaterThanOrEqual(24);
  });

  it('retorna inactiveTokenClients con clientes sin pedidos en 90 días', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.inactiveTokenClients.length).toBeGreaterThan(0);
    const client = res.body.data.inactiveTokenClients[0] as { name: string };
    expect(client.name).toBe('Cliente Inactivo');
  });

  it('super_admin también puede acceder a admin-widgets', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
  });
});

// ─── Operativo Widgets ────────────────────────────────────────────────────────

describe('GET /api/v1/dashboard/operativo-widgets — con datos', () => {
  let operativoToken: string;
  let otroOperativoToken: string;
  let tenantId: string;
  let operativoId: string;

  const superEmail = `ow-data-super-${Date.now()}@example.com`;
  const opEmail = `ow-data-op-${Date.now()}@example.com`;
  const otroOpEmail = `ow-data-op2-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'OperativoWidget Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    const superAdminToken = superLogin.body.data.token as string;

    // Crear operativo principal
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opRow = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 AND tenant_id = $2',
      [opEmail, tenantId],
    );
    operativoId = opRow.rows[0]!.id;

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;

    // Crear otro operativo
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: otroOpEmail, password, role: 'operativo' });

    const otroOpLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: otroOpEmail, password });
    otroOperativoToken = otroOpLogin.body.data.token as string;

    // Artículo con alerta crítica
    await pool.query(
      `INSERT INTO inventory_items (id, tenant_id, sku, name, quantity, warning_threshold, critical_threshold, safe_threshold, alert_status)
       VALUES (gen_random_uuid(), $1, 'OWSKU-001', 'Item Critico Op', 1, 10, 5, 15, 'critical')`,
      [tenantId],
    );

    // Tarjeta asignada al operativo principal en estado todo
    await pool.query(
      `INSERT INTO kanban_cards (id, tenant_id, status, origin, type, is_blocked, items, order_number, assigned_user_id)
       VALUES (gen_random_uuid(), $1, 'todo', 'manual', 'order', false, '[]', 'ORD-ASSIGNED-001', $2)`,
      [tenantId, operativoId],
    );
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('retorna assignedCards solo del operativo autenticado', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/operativo-widgets')
      .set('Authorization', `Bearer ${operativoToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.assignedCards.length).toBe(1);
    const card = res.body.data.assignedCards[0] as { orderNumber: string };
    expect(card.orderNumber).toBe('ORD-ASSIGNED-001');
  });

  it('otro operativo NO ve tarjetas del primer operativo', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/operativo-widgets')
      .set('Authorization', `Bearer ${otroOperativoToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.assignedCards.length).toBe(0);
  });

  it('retorna criticalAlerts solo con alertas críticas', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/operativo-widgets')
      .set('Authorization', `Bearer ${operativoToken}`);

    expect(res.status).toBe(200);
    const { criticalAlerts } = res.body.data as { criticalAlerts: Array<{ alertStatus: string }> };
    expect(criticalAlerts.length).toBeGreaterThan(0);
    expect(criticalAlerts.every(a => a.alertStatus === 'critical')).toBe(true);
  });
});

// ─── Widgets — Control de acceso 403 ─────────────────────────────────────────

describe('GET /api/v1/dashboard — control de acceso widgets', () => {
  let adminToken: string;
  let operativoToken: string;
  let tenantId: string;

  const superEmail = `wrbac-super-${Date.now()}@example.com`;
  const adminEmail = `wrbac-admin-${Date.now()}@example.com`;
  const opEmail = `wrbac-op-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Widget RBAC Tenant', email: superEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const superLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    const superAdminToken = superLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: adminEmail, password, role: 'admin' });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.data.token as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: opEmail, password, role: 'operativo' });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password });
    operativoToken = opLogin.body.data.token as string;
  });

  afterAll(async () => {
    await cleanupTenant(tenantId);
  });

  it('operativo llama a /admin-widgets → 403', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/admin-widgets')
      .set('Authorization', `Bearer ${operativoToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('admin llama a /operativo-widgets → 403', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/operativo-widgets')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('/admin-widgets sin token → 401', async () => {
    const res = await request(app).get('/api/v1/dashboard/admin-widgets');
    expect(res.status).toBe(401);
  });

  it('/operativo-widgets sin token → 401', async () => {
    const res = await request(app).get('/api/v1/dashboard/operativo-widgets');
    expect(res.status).toBe(401);
  });
});
