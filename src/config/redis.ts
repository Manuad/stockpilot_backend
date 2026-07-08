import { Redis } from 'ioredis';
import { env } from './env.js';

export const redis = new Redis(env.redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

// Prevent unhandled error events from crashing the process when Redis is unavailable
redis.on('error', () => { /* handled at call sites */ });
