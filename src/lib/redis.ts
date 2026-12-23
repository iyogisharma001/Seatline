import Redis from 'ioredis';
import { config } from './config';

const globalForRedis = globalThis as unknown as { redis?: Redis | null };

/** Returns a shared Redis client, or null when REDIS_URL is not configured. */
export function getRedis(): Redis | null {
  if (globalForRedis.redis !== undefined) return globalForRedis.redis;
  if (!config.redisUrl) {
    globalForRedis.redis = null;
    return null;
  }
  const client = new Redis(config.redisUrl, {
    maxRetriesPerRequest: 1,
    commandTimeout: 1000,
    connectTimeout: 1500,
  });
  client.on('error', () => { /* surfaced per command; booking falls back to PostgreSQL */ });
  globalForRedis.redis = client;
  return client;
}
