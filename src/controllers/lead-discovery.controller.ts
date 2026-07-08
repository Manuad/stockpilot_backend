import { z } from 'zod';
import { Redis } from 'ioredis';
import type { Request, Response, NextFunction } from 'express';
import { authService } from '../services/auth.service.js';
import * as leadDiscoveryService from '../services/lead-discovery.service.js';
import { env } from '../config/index.js';

const ADMIN_ROLES = ['admin', 'super_admin'] as const;

const startDiscoverySchema = z.object({
  keyword: z.string().min(1).max(200),
  location: z.string().min(1).max(200),
});

export async function startDiscovery(req: Request, res: Response, next: NextFunction) {
  const parsed = startDiscoverySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const taskId = await leadDiscoveryService.startDiscovery(req.tenant!.id, parsed.data.keyword, parsed.data.location);
    res.status(202).json({ data: { taskId } });
  } catch (e) {
    next(e);
  }
}

export async function getDiscoveryStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const taskId = req.params['taskId'] as string;
    const record = await leadDiscoveryService.getDiscoveryStatus(req.tenant!.id, taskId);
    if (!record) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tarea no encontrada' } });
      return;
    }
    res.json({
      data: {
        taskId: record.taskId,
        status: record.status,
        keyword: record.keyword,
        location: record.location,
        resultCount: record.resultCount,
        results: record.results,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
    });
  } catch (e) {
    next(e);
  }
}

export async function discoverySse(req: Request, res: Response) {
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

  const taskId = req.params['taskId'] as string;
  const channel = `sse:${payload.tenantId}:lead-discovery:${taskId}`;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const subscriber = new Redis(env.redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
  subscriber.on('error', () => { /* ignore */ });
  await subscriber.connect();
  await subscriber.subscribe(channel);

  subscriber.on('message', (_ch, message) => {
    res.write(`data: ${message}\n\n`);
  });

  req.on('close', async () => {
    await subscriber.unsubscribe(channel);
    await subscriber.quit();
  });
}
