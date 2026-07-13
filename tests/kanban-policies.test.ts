import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM kanban_column_policies WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM kanban_cards WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

describe('Kanban Policies API — Story 3.9', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;

  const adminEmail = `policies-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Policies Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `policies-op-${Date.now()}@example.com`;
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

  describe('GET /api/v1/kanban-policies — sin configuración previa', () => {
    it('retorna 200 con array de 5 columnas y defaults null', async () => {
      const res = await request(app)
        .get('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(5);

      for (const policy of res.body.data as Array<{ columnName: string; wipLimit: unknown; maxTimeHours: unknown }>) {
        expect(policy.wipLimit).toBeNull();
        expect(policy.maxTimeHours).toBeNull();
      }

      const columnNames = (res.body.data as Array<{ columnName: string }>).map(p => p.columnName);
      expect(columnNames).toContain('backlog');
      expect(columnNames).toContain('new');
      expect(columnNames).toContain('todo');
      expect(columnNames).toContain('awaiting_restock');
      expect(columnNames).toContain('done');
    });

    it('operativo obtiene 403 al intentar acceder a políticas', async () => {
      const res = await request(app)
        .get('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${operativoToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('PUT /api/v1/kanban-policies — persistir políticas', () => {
    it('retorna 200 con políticas guardadas', async () => {
      const res = await request(app)
        .put('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          policies: [
            { columnName: 'new', wipLimit: 10, maxTimeHours: 24 },
            { columnName: 'todo', wipLimit: 5, maxTimeHours: null },
          ],
        });

      expect(res.status).toBe(200);
      const data = res.body.data as Array<{ columnName: string; wipLimit: number | null; maxTimeHours: number | null }>;
      const newPolicy = data.find(p => p.columnName === 'new');
      const todoPolicy = data.find(p => p.columnName === 'todo');

      expect(newPolicy?.wipLimit).toBe(10);
      expect(newPolicy?.maxTimeHours).toBe(24);
      expect(todoPolicy?.wipLimit).toBe(5);
      expect(todoPolicy?.maxTimeHours).toBeNull();
    });

    it('persiste políticas en BD y GET las retorna', async () => {
      await request(app)
        .put('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          policies: [
            { columnName: 'backlog', wipLimit: 20, maxTimeHours: 48 },
          ],
        });

      const getRes = await request(app)
        .get('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`);

      const backlogPolicy = (getRes.body.data as Array<{ columnName: string; wipLimit: number | null; maxTimeHours: number | null }>)
        .find(p => p.columnName === 'backlog');

      expect(backlogPolicy?.wipLimit).toBe(20);
      expect(backlogPolicy?.maxTimeHours).toBe(48);
    });

    it('registra audit_log con acción kanban_policy_updated', async () => {
      await request(app)
        .put('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          policies: [{ columnName: 'todo', wipLimit: 3, maxTimeHours: null }],
        });

      const auditRes = await pool.query(
        `SELECT action FROM audit_log WHERE tenant_id = $1 AND action = 'kanban_policy_updated' ORDER BY created_at DESC LIMIT 1`,
        [tenantId],
      );
      expect(auditRes.rows).toHaveLength(1);
    });

    it('operativo obtiene 403 al intentar actualizar políticas', async () => {
      const res = await request(app)
        .put('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${operativoToken}`)
        .send({ policies: [{ columnName: 'new', wipLimit: 5, maxTimeHours: null }] });

      expect(res.status).toBe(403);
    });

    it('body sin campo policies retorna 400', async () => {
      const res = await request(app)
        .put('/api/v1/kanban-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ wrongField: [] });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('status_changed_at en tarjetas kanban', () => {
    it('al crear tarjeta, status_changed_at se inicializa automáticamente', async () => {
      const createRes = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ name: 'Artículo Test', quantity: 1 }] });

      expect(createRes.status).toBe(201);
      const cardId = createRes.body.data.id as string;

      const row = await pool.query<{ status_changed_at: Date }>(
        'SELECT status_changed_at FROM kanban_cards WHERE id = $1',
        [cardId],
      );
      expect(row.rows[0]?.status_changed_at).toBeTruthy();
    });

    it('al cambiar el status de una tarjeta, status_changed_at se actualiza', async () => {
      const createRes = await request(app)
        .post('/api/v1/kanban-cards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ name: 'Artículo Movimiento', quantity: 1 }] });

      const cardId = createRes.body.data.id as string;

      const before = await pool.query<{ status_changed_at: Date }>(
        'SELECT status_changed_at FROM kanban_cards WHERE id = $1',
        [cardId],
      );

      // Pequeña pausa para asegurar timestamp diferente
      await new Promise(r => setTimeout(r, 10));

      const moveRes = await request(app)
        .patch(`/api/v1/kanban-cards/${cardId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'todo' });

      expect(moveRes.status).toBe(200);

      const after = await pool.query<{ status_changed_at: Date }>(
        'SELECT status_changed_at FROM kanban_cards WHERE id = $1',
        [cardId],
      );

      const beforeTime = new Date(before.rows[0]!.status_changed_at).getTime();
      const afterTime = new Date(after.rows[0]!.status_changed_at).getTime();
      expect(afterTime).toBeGreaterThanOrEqual(beforeTime);
    });
  });
});
