import { NextResponse } from 'next/server';
import { z } from 'zod';
import { route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { checkInTicket } from '@/lib/booking';

const schema = z.object({ code: z.string().trim().min(4).max(40), eventId: z.string().optional() });

export const POST = route(async (req: Request) => {
  await requireAdmin();
  const body = schema.parse(await req.json());
  return NextResponse.json(await checkInTicket(body.code, body.eventId || undefined));
});
