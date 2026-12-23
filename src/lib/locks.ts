import { getRedis } from './redis';

/**
 * Redis is a fast-path filter in front of PostgreSQL: it rejects most contended
 * hold attempts before they reach a row lock. PostgreSQL stays authoritative, so
 * every function here degrades to "no opinion" when Redis is down.
 */

const ACQUIRE = `
local allowed = { [ARGV[1]] = true }
for i = 3, #ARGV do allowed[ARGV[i]] = true end
for i, key in ipairs(KEYS) do
  local owner = redis.call('GET', key)
  if owner and not allowed[owner] then return 0 end
end
for i, key in ipairs(KEYS) do
  redis.call('SET', key, ARGV[1], 'PX', ARGV[2])
end
return 1`;

const RELEASE = `
local released = 0
for i, key in ipairs(KEYS) do
  if redis.call('GET', key) == ARGV[1] then
    redis.call('DEL', key)
    released = released + 1
  end
end
return released`;

const key = (eventId: string, seatId: string) => `seat-lock:{${eventId}}:${seatId}`;

export type LockResult = 'acquired' | 'contended' | 'unavailable';

/** Atomically locks every seat for `owner`, or none of them. Locks owned by `replaces` are taken over. */
export async function acquireSeatLocks(
  eventId: string, seatIds: string[], owner: string, ttlMs: number, replaces: string[] = [],
): Promise<LockResult> {
  const redis = getRedis();
  if (!redis) return 'unavailable';
  try {
    const ok = await redis.eval(ACQUIRE, seatIds.length, ...seatIds.map((s) => key(eventId, s)), owner, String(ttlMs), ...replaces);
    return ok === 1 ? 'acquired' : 'contended';
  } catch {
    return 'unavailable';
  }
}

/** Releases only the locks still owned by `owner`. */
export async function releaseSeatLocks(eventId: string, seatIds: string[], owner: string): Promise<void> {
  const redis = getRedis();
  if (!redis || seatIds.length === 0) return;
  try {
    await redis.eval(RELEASE, seatIds.length, ...seatIds.map((s) => key(eventId, s)), owner);
  } catch {
    /* locks carry a TTL; they expire on their own */
  }
}
