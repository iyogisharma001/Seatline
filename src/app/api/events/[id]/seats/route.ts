import { NextResponse } from 'next/server';
import { route } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { getSeatMap } from '@/lib/booking';
import { notFound } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export const GET = route(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await getCurrentUser();
  const seats = await getSeatMap(id, user?.id);
  if (!seats.length) throw notFound('Event');
  return NextResponse.json({ seats }, { headers: { 'cache-control': 'no-store' } });
});
