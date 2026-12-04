import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ status: z.enum(['DRAFT', 'ON_SALE', 'CANCELLED']) });

export const PATCH = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const { id } = await params;
  const { status } = schema.parse(await req.json());
  const event = await prisma.event.update({ where: { id }, data: { status } });
  await prisma.activity.create({ data: { type: 'event.status', message: `"${event.title}" is now ${status.replace('_', ' ').toLowerCase()}`, eventId: id } });
  return NextResponse.json({ event });
});
