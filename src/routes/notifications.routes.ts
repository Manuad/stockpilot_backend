import { Router } from 'express';
import { authService } from '../services/auth.service.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireRole } from '../middlewares/role-check.js';
import { sseService } from '../services/sse.service.js';
import { db } from '../config/index.js';
import { notificationRepository } from '../repositories/notification.repository.js';

export const notificationsRouter = Router();

const ADMIN_ROLES = ['admin', 'super_admin'] as const;

// SSE endpoint — auth via query param because EventSource cannot set headers
notificationsRouter.get('/sse', async (req, res) => {
  const token = req.query['token'];
  if (!token || typeof token !== 'string') {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token requerido' } });
    return;
  }

  let payload: ReturnType<typeof authService.verifyToken>;
  try {
    payload = authService.verifyToken(token);
  } catch {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token inválido o expirado' } });
    return;
  }

  if (!ADMIN_ROLES.includes(payload.role as typeof ADMIN_ROLES[number])) {
    res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Acceso denegado' } });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const remove = await sseService.addClient(payload.tenantId, res);

  req.on('close', remove);
});

// REST endpoints — standard JWT auth
notificationsRouter.get('/', requireAuth, requireRole(...ADMIN_ROLES), async (req, res) => {
  const limit = Math.min(Number(req.query['limit'] ?? 20), 50);
  const rows = await notificationRepository(db).findByTenant(req.tenant!.id, limit);
  res.json({ data: rows });
});

notificationsRouter.patch('/:id/read', requireAuth, requireRole(...ADMIN_ROLES), async (req, res) => {
  const id = req.params['id'] as string;
  const row = await notificationRepository(db).markRead(req.tenant!.id, id);
  if (!row) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Notificación no encontrada' } });
    return;
  }
  res.json({ data: row });
});
