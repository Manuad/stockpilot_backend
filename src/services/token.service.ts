import { randomUUID, createHash } from 'crypto';
import { db } from '../config/index.js';
import { tokenRepository } from '../repositories/token.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { ApiToken } from '../models/client.model.js';

export function hashToken(plainToken: string): string {
  return createHash('sha256').update(plainToken).digest('hex');
}

export async function createToken(tenantId: string, actorId: string, clientId: string): Promise<{ token: ApiToken; plainText: string }> {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const clientRepo = clientRepository(pgClient);
    const tokenRepo = tokenRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const client = await clientRepo.findById(tenantId, clientId);
    if (!client) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('No se encontró el cliente.'), { code: 'NOT_FOUND', status: 404 });
    }

    const plainText = randomUUID();
    const tokenHash = hashToken(plainText);
    const token = await tokenRepo.create(tenantId, clientId, tokenHash);

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'api_token_created',
      payload: { tokenId: token.id, clientId },
    });

    await pgClient.query('COMMIT');
    return { token, plainText };
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function pauseToken(tenantId: string, actorId: string, clientId: string, tokenId: string): Promise<ApiToken> {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const tokenRepo = tokenRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await tokenRepo.findById(tenantId, tokenId);
    if (!existing || existing.externalClientId !== clientId) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }
    if (existing.status === 'revoked') {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('No se puede modificar un token revocado.'), { code: 'TOKEN_REVOKED', status: 409 });
    }

    const updated = await tokenRepo.updateStatus(tenantId, tokenId, 'paused', null);
    if (!updated) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'api_token_paused',
      payload: { tokenId, clientId },
    });

    await pgClient.query('COMMIT');
    return updated;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function revokeToken(tenantId: string, actorId: string, clientId: string, tokenId: string): Promise<ApiToken> {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const tokenRepo = tokenRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await tokenRepo.findById(tenantId, tokenId);
    if (!existing || existing.externalClientId !== clientId) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }
    if (existing.status === 'revoked') {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('El token ya está revocado.'), { code: 'TOKEN_ALREADY_REVOKED', status: 409 });
    }

    const updated = await tokenRepo.updateStatus(tenantId, tokenId, 'revoked', new Date());
    if (!updated) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'api_token_revoked',
      payload: { tokenId, clientId },
    });

    await pgClient.query('COMMIT');
    return updated;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function reactivateToken(tenantId: string, actorId: string, clientId: string, tokenId: string): Promise<ApiToken> {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const tokenRepo = tokenRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await tokenRepo.findById(tenantId, tokenId);
    if (!existing || existing.externalClientId !== clientId) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }
    if (existing.status !== 'paused') {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Solo se pueden reactivar tokens pausados.'), { code: 'TOKEN_NOT_PAUSED', status: 409 });
    }

    const updated = await tokenRepo.updateStatus(tenantId, tokenId, 'active', null);
    if (!updated) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('Token no encontrado.'), { code: 'NOT_FOUND', status: 404 });
    }

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'api_token_reactivated',
      payload: { tokenId, clientId },
    });

    await pgClient.query('COMMIT');
    return updated;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function listTokens(tenantId: string, clientId: string): Promise<ApiToken[]> {
  return tokenRepository(db).findByClientId(tenantId, clientId);
}
