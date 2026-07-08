import type { RequestHandler } from 'express';
import { authService } from '../services/auth.service.js';

export const requireAuth: RequestHandler = (req, res, next) => {
  const header = req.headers['authorization'];
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token inválido o expirado' } });
    return;
  }

  const token = header.slice(7);
  try {
    const payload = authService.verifyToken(token);
    // AD-11: canonical req.tenant shape
    req.tenant = {
      id: payload.tenantId,
      actorId: payload.userId,
      role: payload.role,
      ...(payload.isImpersonating ? { isImpersonating: true as const } : {}),
    };
    next();
  } catch {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token inválido o expirado' } });
  }
};
