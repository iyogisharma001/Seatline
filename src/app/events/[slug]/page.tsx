import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { expireStaleOrders, getSeatMap } from '@/lib/booking';
import { config } from '@/lib/config';
import { categoryLabel, eventDate, money } from '@/lib/format';
import { Poster } from '@/components/Poster';
import { SeatPicker } from '@/components/SeatPicker';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const event = await prisma.event.findUnique({ where: { slug }, select: { title: true, subtitle: true } });
  return event ? { title: event.title, description: event.subtitle } : {};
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
    <div className="pt-8">
      <Poster hue={event.hue} category={event.category} startsAt={event.startsAt} title={event.title} size="banner" />

      <div className="my-8 grid gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <p className="text-sm font-medium tracking-wider text-accent uppercase">{categoryLabel[event.category]}</p>
          <p className="mt-1 text-xl text-zinc-200">{event.subtitle}</p>
          <p className="mt-4 max-w-2xl leading-relaxed text-muted">{event.description}</p>
        </div>
        <dl className="card grid h-fit grid-cols-2 gap-x-8 gap-y-3 p-5 text-sm md:grid-cols-1">
          <div><dt className="text-muted">When</dt><dd className="font-medium">{eventDate(event.startsAt)}</dd></div>
          <div><dt className="text-muted">Where</dt><dd className="font-medium">{event.venue.name}</dd><dd className="text-muted">{event.venue.address}, {event.venue.city}</dd></div>
          <div><dt className="text-muted">Prices</dt><dd className="font-medium">{money(event.standardPriceCents)} – {money(event.premiumPriceCents)}</dd></div>
        </dl>
      </div>

      {event.status === 'CANCELLED' && (
        <p className="mb-6 rounded-xl border border-bad/30 bg-bad/10 p-4 text-bad">This event has been cancelled.</p>
      )}
      {pending && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/10 p-4 text-sm">
          <span>You’re holding <strong>{pending.seatLabels.join(', ')}</strong>. Finish checkout before the hold runs out.</span>
          <Link href={`/checkout/${pending.id}`} className="btn-primary !py-1.5">Continue checkout</Link>
        </div>
      )}

      <SeatPicker
        eventId={event.id}
        slug={event.slug}
        initialSeats={seats}
        maxPerOrder={event.maxPerOrder}
        feeCents={config.bookingFeeCents}
        holdMinutes={config.holdMinutes}
        signedIn={!!user}
        onSale={onSale}
      />
    </div>
  );
}
