import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { cancelOrder } from '@/lib/booking';
import { notFound } from '@/lib/errors';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      payments: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, amountCents: true, failureReason: true, createdAt: true } },
      tickets: { select: { code: true, seat: { select: { label: true } }, checkedInAt: true } },
    },
  });
  if (!order || order.userId !== user.id) throw notFound('Order');
  return NextResponse.json({ order });
});

/** Cancel an unpaid hold and release its seats. */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  await cancelOrder(user.id, id);
  return NextResponse.json({ ok: true });
});
