import { NextResponse } from 'next/server';
import { z } from 'zod';
import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { createHold } from '@/lib/booking';
import { rateLimit } from '@/lib/rateLimit';

const schema = z.object({ eventId: z.string().min(1), seatIds: z.array(z.string().min(1)).min(1).max(10) });

/** Hold seats: creates a PENDING order that expires after HOLD_MINUTES. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  await rateLimit(`hold:${user.id}`, 20, 60);
  const body = schema.parse(await req.json());
  const order = await createHold(user.id, body.eventId, body.seatIds);
  return NextResponse.json({ order }, { status: 201 });
});
