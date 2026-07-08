import type { RequestHandler } from 'express';
import { redis } from '../config/redis.js';

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 60;
const REDIS_TIMEOUT_MS = 500;

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Redis timeout')), REDIS_TIMEOUT_MS),
    ),
  ]);
}

export const apiTokenRateLimiter: RequestHandler = async (req, res, next) => {
  const tokenHash = req.b2bTokenHash;
  if (!tokenHash) {
    next();
    return;
  }

  const key = `rl:b2b:${tokenHash}`;

  try {
    const current = await withTimeout(redis.incr(key));
    if (current === 1) {
      await withTimeout(redis.expire(key, RATE_LIMIT_WINDOW_SECONDS));
    }
    if (current > RATE_LIMIT_MAX_REQUESTS) {
      res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Demasiadas solicitudes. Intenta de nuevo en un momento.' } });
      return;
    }
    next();
  } catch {
    // Redis failure or timeout: fail open to avoid blocking legit requests
    next();
  }
};
