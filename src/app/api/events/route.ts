import { NextResponse } from 'next/server';
import { route } from '@/lib/api';
import { listEvents } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const url = new URL(req.url);
  const events = await listEvents({ category: url.searchParams.get('category') ?? undefined, q: url.searchParams.get('q') ?? undefined });
  return NextResponse.json({
    events: events.map((e) => ({
      id: e.id, slug: e.slug, title: e.title, subtitle: e.subtitle, category: e.category, startsAt: e.startsAt,
      venue: { name: e.venue.name, city: e.venue.city, timezone: e.venue.timezone },
      fromPriceCents: Math.min(e.standardPriceCents, e.premiumPriceCents),
      seats: { total: e.total, available: e.available },
    })),
  });
});
