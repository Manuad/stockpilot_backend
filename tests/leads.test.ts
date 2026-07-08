import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app } from '../src/app.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'] });

async function cleanupTenant(tenantId: string) {
  await pool.query('DELETE FROM leads WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

afterAll(async () => {
  await pool.end();
});

// ─── Migración: estructura de tabla leads ────────────────────────────────────

describe('Migración 013 — tabla leads', () => {
  it('la tabla leads existe con las columnas requeridas', async () => {
    const res = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leads'
      ORDER BY column_name
    `);
    const cols = res.rows.map((r: { column_name: string }) => r.column_name);
    expect(cols).toContain('id');
    expect(cols).toContain('tenant_id');
    expect(cols).toContain('name');
    expect(cols).toContain('address');
    expect(cols).toContain('phone');
    expect(cols).toContain('rating');
    expect(cols).toContain('reviews_count');
    expect(cols).toContain('priority');
    expect(cols).toContain('status');
    expect(cols).toContain('assigned_to');
    expect(cols).toContain('created_at');
  });

  it('el enum lead_status tiene los valores correctos', async () => {
    const res = await pool.query(`
      SELECT enumlabel
      FROM pg_enum
      JOIN pg_type ON pg_enum.enumtypid = pg_type.oid
      WHERE pg_type.typname = 'lead_status'
      ORDER BY enumlabel
    `);
    const values = res.rows.map((r: { enumlabel: string }) => r.enumlabel);
    expect(values).toEqual(['CLIENT', 'COLD_PROSPECT', 'CONTACTED', 'INVALID']);
  });

  it('existe el índice único (tenant_id, phone)', async () => {
    const res = await pool.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'leads'
      ORDER BY indexname
    `);
    const indexes = res.rows.map((r: { indexname: string }) => r.indexname);
    expect(indexes).toContain('idx_leads_tenant_phone');
    expect(indexes).toContain('idx_leads_tenant');
  });
});

// ─── Integración: POST /api/v1/leads ─────────────────────────────────────────

describe('POST /api/v1/leads — creación e ingesta de leads', () => {
  let adminToken: string;
  let tenantId: string;
  let operativoToken: string;

  const adminEmail = `leads-admin-${Date.now()}@example.com`;
  const password = 'SecurePass99';

  const sampleLead = {
    name: 'Refaccionaria El Piston',
    address: 'Av. Insurgentes 123, CDMX',
    phone: '+525512345678',
    rating: 4.5,
    reviewsCount: 120,
    priority: 2,
  };

  beforeAll(async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Leads Test Tenant', email: adminEmail, password });
    expect(regRes.status).toBe(201);
    tenantId = regRes.body.data.tenantId as string;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    adminToken = loginRes.body.data.token as string;

    const opEmail = `leads-op-${Date.now()}@example.com`;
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

  it('crea un lead y retorna 201 con los datos correctos', async () => {
    const res = await request(app)
      .post('/api/v1/leads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(sampleLead);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: sampleLead.name,
      address: sampleLead.address,
      phone: sampleLead.phone,
      rating: sampleLead.rating,
      reviewsCount: sampleLead.reviewsCount,
      priority: sampleLead.priority,
      status: 'COLD_PROSPECT',
    });
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.tenantId).toBe(tenantId);
  });

  it('retorna 409 DUPLICATE_LEAD_PHONE al crear lead con teléfono duplicado en el mismo tenant', async () => {
    const res = await request(app)
      .post('/api/v1/leads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(sampleLead);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_LEAD_PHONE');
  });

  it('permite el mismo teléfono en tenants diferentes (aislamiento multi-tenant)', async () => {
    const email2 = `leads-tenant2-${Date.now()}@example.com`;
    const regRes2 = await request(app)
      .post('/api/v1/auth/register')
      .send({ tenantName: 'Leads Tenant 2', email: email2, password });
    expect(regRes2.status).toBe(201);
    const tenantId2 = regRes2.body.data.tenantId as string;

    const loginRes2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email2, password });
    const token2 = loginRes2.body.data.token as string;

    const res = await request(app)
      .post('/api/v1/leads')
      .set('Authorization', `Bearer ${token2}`)
      .send(sampleLead);
    expect(res.status).toBe(201);

    await cleanupTenant(tenantId2);
  });

  it('retorna 403 FORBIDDEN para rol operativo en POST /api/v1/leads', async () => {
    const res = await request(app)
      .post('/api/v1/leads')
      .set('Authorization', `Bearer ${operativoToken}`)
      .send(sampleLead);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('retorna 400 VALIDATION_ERROR con datos faltantes (sin phone)', async () => {
    const res = await request(app)
      .post('/api/v1/leads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Sin Teléfono', address: 'Alguna dirección' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('retorna 401 sin token de autenticación', async () => {
    const res = await request(app)
      .post('/api/v1/leads')
      .send(sampleLead);

    expect(res.status).toBe(401);
  });
});
