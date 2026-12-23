import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { clientIp, route } from '@/lib/api';
import { prisma } from '@/lib/db';
import { rateLimit } from '@/lib/rateLimit';
import { getRedis } from '@/lib/redis';
import { safeNextPath } from '@/lib/safe-next';

const request = (headers: Record<string, string> = {}) => new Request('http://localhost/', { headers });

describe('request handling', () => {
  it('ignores forged entries at the front of X-Forwarded-For', () => {
    expect(clientIp(request({ 'x-forwarded-for': '1.2.3.4, 203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientIp(request())).toBe('local');
  });

  it('blocks a key after its limit, without affecting other keys', async () => {
    const key = `test:${randomUUID()}`;
    for (let i = 0; i < 3; i++) await rateLimit(key, 3, 60);
    await expect(rateLimit(key, 3, 60)).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    await expect(rateLimit(`${key}:other`, 3, 60)).resolves.toBeUndefined();
  });

  it('answers 404 when an update targets a missing record', async () => {
    const handler = route(async () => {
      await prisma.event.update({ where: { id: 'missing' }, data: { status: 'DRAFT' } });
      return new Response();
    });
    expect((await handler(request(), undefined)).status).toBe(404);
  });

  it('only follows login redirects that stay on this site', () => {
    expect(safeNextPath('/events/jazz?x=1')).toBe('/events/jazz?x=1');
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', '']) expect(safeNextPath(bad)).toBe('/');
  });
});

afterAll(async () => {
  getRedis()?.disconnect();
  await prisma.$disconnect();
});
