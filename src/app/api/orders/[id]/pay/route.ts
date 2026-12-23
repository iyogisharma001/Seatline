import { NextResponse } from 'next/server';
import { z } from 'zod';
import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { payOrder } from '@/lib/booking';
import { rateLimit } from '@/lib/rateLimit';

const schema = z.object({ simulateDecline: z.boolean().optional() }).default({});

/** Pay for a held order. Requires an Idempotency-Key header; retries are safe. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  await rateLimit(`pay:${user.id}`, 20, 60);
  const { id } = await params;
  const text = await req.text();
  const body = schema.parse(text ? JSON.parse(text) : {});
  const result = await payOrder(user.id, id, req.headers.get('idempotency-key') ?? '', { forceDecline: body.simulateDecline });
  const status = result.payment.status === 'SUCCEEDED' ? 200 : result.payment.status === 'FAILED' ? 402 : 409;
  return NextResponse.json(
    { order: result.order, payment: result.payment, replayed: result.replayed },
    { status, headers: result.replayed ? { 'idempotent-replayed': 'true' } : undefined },
  );
});
