import { createHash } from 'crypto';
import type { RequestHandler } from 'express';
import { db } from '../config/index.js';
import { tokenRepository } from '../repositories/token.repository.js';
import { clientRepository } from '../repositories/client.repository.js';

export const requireApiToken: RequestHandler = async (req, res, next) => {
  const header = req.headers['authorization'];
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token de API inválido o ausente.' } });
    return;
  }

  const rawToken = header.slice(7);
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');

  try {
    const tokenRepo = tokenRepository(db);
    const token = await tokenRepo.findByHashGlobal(tokenHash);

    if (!token || token.status === 'revoked') {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token de API inválido o revocado.' } });
      return;
    }

    if (token.status === 'paused') {
      res.status(403).json({ error: { code: 'TOKEN_PAUSED', message: 'El acceso está suspendido temporalmente.' } });
      return;
    }

    const clientRepo = clientRepository(db);
    const client = await clientRepo.findById(token.tenantId, token.externalClientId);

    if (!client || !client.isActive) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Cliente externo inactivo o no encontrado.' } });
      return;
    }

    // AD-11: canonical req.tenant shape for external_client
    req.tenant = {
      id: token.tenantId,
      actorId: token.externalClientId,
      role: 'external_client',
    };

    // Attach raw token hash for rate limiting without exposing plain token
    req.b2bTokenHash = tokenHash;

    next();
  } catch (e) {
    next(e);
  }
};
