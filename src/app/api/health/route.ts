import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getRedis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

export async function GET() {
  const checks: Record<string, string> = {};
  try { await prisma.$queryRaw`SELECT 1`; checks.postgres = 'ok'; } catch { checks.postgres = 'down'; }
  const redis = getRedis();
  if (!redis) checks.redis = 'disabled';
  else { try { await redis.ping(); checks.redis = 'ok'; } catch { checks.redis = 'down (falling back to PostgreSQL locks)'; } }
  const healthy = checks.postgres === 'ok';
  return NextResponse.json({ status: healthy ? 'ok' : 'degraded', checks }, { status: healthy ? 200 : 503 });
}
