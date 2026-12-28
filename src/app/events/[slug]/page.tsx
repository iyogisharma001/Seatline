import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { expireStaleOrders, getSeatMap } from '@/lib/booking';
import { config } from '@/lib/config';
import { categoryLabel, eventSummary, money, priceRange } from '@/lib/format';
import { Poster } from '@/components/Poster';
import { SeatPicker } from '@/components/SeatPicker';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const event = await prisma.event.findUnique({ where: { slug }, include: { venue: true } });
  if (!event || event.status === 'DRAFT') return {}; // a draft's title is not public either
  return { title: event.title, description: eventSummary(event) };
}

export default async function EventPage({ params }: Params) {
  const { slug } = await params;
  const event = await prisma.event.findUnique({ where: { slug }, include: { venue: true } });
  const user = await getCurrentUser();
  if (!event || (event.status === 'DRAFT' && user?.role !== 'ADMIN')) notFound();

  await expireStaleOrders(event.id);
  const seats = await getSeatMap(event.id, user?.id);
  const pending = user
    ? await prisma.order.findFirst({ where: { userId: user.id, eventId: event.id, status: 'PENDING', expiresAt: { gt: new Date() } } })
    : null;
  const onSale = event.status === 'ON_SALE' && event.startsAt > new Date();

  return (
    <div className="flex flex-col">
      <Poster hue={event.hue} startsAt={event.startsAt} timeZone={event.venue.timezone} title={event.title} subtitle={event.subtitle} />

      {/* On a phone the seat map comes before the description; the venue stays on top. */}
      <dl className="contents md:my-5 md:grid md:grid-cols-[1.6fr_1fr_1fr] md:gap-12">
        <div className="max-md:order-last max-md:mt-8">
          <dt className="text-sm text-muted">{categoryLabel[event.category]}</dt>
          <dd className="max-w-prose">{event.description}</dd>
        </div>
        <div className="max-md:py-4">
          <dt className="text-sm text-muted">Where</dt>
          <dd><strong className="font-semibold">{event.venue.name}</strong><span className="text-muted max-md:before:content-[',_'] md:block">{event.venue.address}, {event.venue.city}</span></dd>
        </div>
        <div className="max-md:order-last max-md:mt-5">
          <dt className="text-sm text-muted">Prices</dt>
          <dd><strong className="font-semibold tabular-nums">{priceRange(event)}</strong><span className="block text-muted">plus {money(config.bookingFeeCents)} booking fee a seat</span></dd>
        </div>
      </dl>

      {event.status === 'CANCELLED' && (
        <p className="notice-bad mb-6 font-semibold">This event has been cancelled.</p>
      )}
      {pending && (
        <div className="notice-ok mb-6 flex flex-wrap items-center justify-between gap-3">
          <span>You’re holding <strong>{pending.seatLabels.join(', ')}</strong>. Finish checkout before the hold runs out.</span>
          <Link href={`/checkout/${pending.id}`} className="btn bg-ink text-canvas hover:bg-canvas hover:text-ink">Continue checkout</Link>
        </div>
      )}

      <SeatPicker
        eventId={event.id}
        slug={event.slug}
        initialSeats={seats}
        maxPerOrder={event.maxPerOrder}
        prices={{ STANDARD: event.standardPriceCents, PREMIUM: event.premiumPriceCents }}
        feeCents={config.bookingFeeCents}
        holdMinutes={config.holdMinutes}
        signedIn={!!user}
        onSale={onSale}
      />
    </div>
  );
}
