import { NextResponse } from 'next/server';
import { route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { adminOverview, createEvent, createEventSchema } from '@/lib/catalog';

export const GET = route(async () => {
  await requireAdmin();
  return NextResponse.json(await adminOverview());
});

export const POST = route(async (req: Request) => {
  await requireAdmin();
  const event = await createEvent(createEventSchema.parse(await req.json()));
  return NextResponse.json({ event }, { status: 201 });
});
