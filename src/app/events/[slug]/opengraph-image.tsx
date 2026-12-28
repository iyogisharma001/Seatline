import { notFound } from 'next/navigation';
import { DateStub, SHARE_SIZE, shareImage } from '@/components/ShareImage';
import { prisma } from '@/lib/db';
import { categoryLabel, dateParts, leadInk, priceRange } from '@/lib/format';

export const alt = 'Event poster with the date, venue and price';
export const size = SHARE_SIZE;
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await prisma.event.findUnique({ where: { slug }, include: { venue: true } });
  if (!event || event.status === 'DRAFT') notFound();
  const { day, monthShort, year, weekday, time, zone } = dateParts(event.startsAt, event.venue.timezone);
  return shareImage({
    lead: leadInk(event.hue),
    kicker: event.subtitle || categoryLabel[event.category],
    title: event.title,
    stub: <DateStub top={weekday} day={day} lines={[monthShort, year]} bottom={`${time} ${zone}`} />,
    footer: `${event.venue.name}, ${event.venue.city}`,
    price: event.status === 'CANCELLED' ? 'CANCELLED' : priceRange(event),
    // Drawn at most once an hour per event, and a new price or date still gets through.
    headers: { 'cache-control': 'public, max-age=300, s-maxage=3600' },
  });
}
