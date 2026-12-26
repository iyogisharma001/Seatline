import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/page-auth';
import { config } from '@/lib/config';
import { eventDate, money } from '@/lib/format';
import { PosterCard } from '@/components/Poster';
import { CheckoutPanel } from '@/components/CheckoutPanel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Checkout' };

export default async function CheckoutPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const user = await pageUser(`/checkout/${orderId}`);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      event: { include: { venue: true } },
      seats: { select: { label: true, tier: true, priceCents: true } },
      payments: { where: { status: { in: ['FAILED', 'REFUNDED'] } }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!order || order.userId !== user.id) notFound();
  if (order.status === 'PAID') redirect(`/orders/${order.id}`);

  const eventCancelled = order.event.status === 'CANCELLED';
  const closed = order.status !== 'PENDING' || eventCancelled;
  const declined = order.payments.filter((p) => p.status === 'FAILED').length;
  const charge = order.payments.some((p) => p.status === 'REFUNDED') ? 'Your payment was refunded.' : 'Nothing was charged.';
  const seats = [...order.seats].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));

  return (
    <div className="mx-auto max-w-5xl pt-5 md:pt-8">
      <Link href={`/events/${order.event.slug}`} className="link inline-block py-1.5">Back to seat map</Link>
      <h1 className="mt-2 mb-5 display text-2xl md:mb-7 md:text-4xl">Checkout</h1>

      <div className="grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_21.5rem] md:gap-12">
        <section>
          <PosterCard hue={order.event.hue} startsAt={order.event.startsAt} timeZone={order.event.venue.timezone} title={order.event.title} short />
          <p className="mt-4 font-semibold">{eventDate(order.event.startsAt, order.event.venue.timezone)}</p>
          <p className="text-muted">{order.event.venue.name}, {order.event.venue.city}</p>
          <ul className="mt-4 border-t-4 border-ink">
            {(seats.length ? seats : order.seatLabels.map((label) => ({ label, tier: null, priceCents: null }))).map((s) => (
              <li key={s.label} className="flex items-baseline justify-between border-b border-line py-2.5 tabular-nums">
                <span>Seat <strong className="display text-xl">{s.label}</strong>{s.tier && <span className="ml-2 text-muted">{s.tier === 'PREMIUM' ? 'Premium' : 'Standard'}</span>}</span>
                {s.priceCents !== null && <span>{money(s.priceCents)}</span>}
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1.5 tabular-nums">
            <div className="flex justify-between text-muted"><dt>Tickets</dt><dd>{money(order.subtotalCents)}</dd></div>
            <div className="flex justify-between text-muted"><dt>Booking fees</dt><dd>{money(order.feeCents)}</dd></div>
            <div className="flex items-baseline justify-between font-semibold"><dt>Total</dt><dd className="display text-2xl">{money(order.totalCents)}</dd></div>
          </dl>
          {declined > 0 && !closed && (
            <p className="mt-4 text-sm text-muted">{declined} declined attempt{declined > 1 ? 's' : ''}. Your seats are still held, so you can try again.</p>
          )}
        </section>

        {closed ? (
          <div className="card space-y-4 p-6">
            <p className="notice-bad">
              {eventCancelled ? 'This event has been cancelled.' : `This hold is ${order.status.toLowerCase()} and its seats were released.`} {charge}
            </p>
            {eventCancelled
              ? <Link href="/" className="btn-primary w-full">Find another event</Link>
              : <Link href={`/events/${order.event.slug}`} className="btn-primary w-full">Pick seats again</Link>}
          </div>
        ) : (
          <CheckoutPanel
            orderId={order.id}
            expiresAt={order.expiresAt.toISOString()}
            totalLabel={money(order.totalCents)}
            holdMs={config.holdMinutes * 60_000}
            eventSlug={order.event.slug}
          />
        )}
      </div>
    </div>
  );
}
