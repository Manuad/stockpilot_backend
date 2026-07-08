import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { StringValue } from 'ms';
import { db } from '../config/index.js';
import { env } from '../config/env.js';
import { tenantRepository } from '../repositories/tenant.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { UserRole } from '../models/user.model.js';

const BCRYPT_ROUNDS = 12;
const DUMMY_HASH = '$2b$12$invalidhashfortimingprotectionnnnnnnnnnnnnnnnnn';

export interface JwtPayload {
  userId: string;
  tenantId: string;
  role: UserRole;
  isImpersonating?: true;
}

export const authService = {
  async register(tenantName: string, email: string, password: string): Promise<{ userId: string; tenantId: string }> {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const tenantRepo = tenantRepository(client);
      const userRepo = userRepository(client);
      const auditRepo = auditLogRepository(client);

      const tenant = await tenantRepo.create(tenantName);
      const user = await userRepo.create(tenant.id, { email, role: 'super_admin', passwordHash });
      await auditRepo.insert(tenant.id, {
        actorId: user.id,
        action: 'TENANT_REGISTERED',
        payload: { tenantName, email },
      });

      await client.query('COMMIT');
      return { userId: user.id, tenantId: tenant.id };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  },

  async login(email: string, password: string): Promise<{ token: string }> {
    const userRepo = userRepository(db);
    const user = await userRepo.findByEmailGlobal(email);

    if (!user) {
      // Timing-safe: always run bcrypt even if user not found
      await bcrypt.compare(password, DUMMY_HASH);
      throw Object.assign(new Error('Credenciales incorrectas'), { code: 'INVALID_CREDENTIALS', status: 401 });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw Object.assign(new Error('Credenciales incorrectas'), { code: 'INVALID_CREDENTIALS', status: 401 });
    }

    const payload: JwtPayload = { userId: user.id, tenantId: user.tenantId, role: user.role };
    const expiresIn = (env.jwtExpiresIn ?? '1h') as StringValue;
    const token = jwt.sign(payload, env.jwtSecret, { expiresIn });
    return { token };
  },

  verifyToken(token: string): JwtPayload {
    const decoded = jwt.verify(token, env.jwtSecret);
    return decoded as JwtPayload;
  },

  async impersonateTenant(
    godmodeActorId: string,
    _godmodeTenantId: string,
    targetTenantId: string,
  ): Promise<{ token: string }> {
    const targetTenant = await tenantRepository(db).findById(targetTenantId);
    if (!targetTenant) {
      throw Object.assign(new Error('Tenant no encontrado'), { code: 'TENANT_NOT_FOUND', status: 404 });
    }
    const payload: JwtPayload = {
      userId: godmodeActorId,
      tenantId: targetTenantId,
      role: 'godmode',
      isImpersonating: true,
    };
    const expiresIn = (env.jwtExpiresIn ?? '1h') as StringValue;
    const token = jwt.sign(payload, env.jwtSecret, { expiresIn });
    await auditLogRepository(db).insert(targetTenantId, {
      actorId: godmodeActorId,
      action: 'GODMODE_IMPERSONATION_START',
      payload: { godmodeSession: true, targetTenantId, actorId: godmodeActorId },
    });
    return { token };
  },
};
