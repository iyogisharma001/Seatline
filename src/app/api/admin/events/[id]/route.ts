import { NextResponse } from 'next/server';
import { z } from 'zod';
import { route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { setEventStatus } from '@/lib/booking';

const schema = z.object({ status: z.enum(['DRAFT', 'ON_SALE', 'CANCELLED']) });

export const PATCH = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const { id } = await params;
  const { status } = schema.parse(await req.json());
  return NextResponse.json({ event: await setEventStatus(id, status) });
});
