import { AppError } from './errors';
import { getRedis } from './redis';

const local = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed-window rate limit. Uses Redis when configured so the limit holds across
 * app replicas; otherwise falls back to a per-process counter.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const redis = getRedis();
  let count: number;
  if (redis) {
    try {
      const k = `rl:${key}`;
      const results = await redis.multi().incr(k).expire(k, windowSeconds, 'NX').exec();
      count = Number(results?.[0]?.[1] ?? 0);
    } catch {
      count = localHit(key, windowSeconds);
    }
  } else {
    count = localHit(key, windowSeconds);
  }
  if (count > limit) throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again shortly.');
}

function localHit(key: string, windowSeconds: number): number {
  const now = Date.now();
  const entry = local.get(key);
  if (!entry || entry.resetAt <= now) {
    if (local.size >= 10_000) for (const [k, v] of local) if (v.resetAt <= now) local.delete(k);
    local.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}
