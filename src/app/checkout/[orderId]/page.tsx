import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/page-auth';
import { config } from '@/lib/config';
import { eventDate, money } from '@/lib/format';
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
      payments: { where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 3 },
    },
  });
  if (!order || order.userId !== user.id) notFound();
  if (order.status === 'PAID') redirect(`/orders/${order.id}`);

  const closed = order.status !== 'PENDING';
  const seats = [...order.seats].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));

  return (
    <div className="mx-auto max-w-4xl pt-10">
      <Link href={`/events/${order.event.slug}`} className="text-sm text-muted hover:text-zinc-200">← Back to seat map</Link>
      <h1 className="mt-3 mb-8 font-display text-3xl font-extrabold tracking-tight">Checkout</h1>

      <div className="grid gap-6 md:grid-cols-[1fr_340px]">
        <section className="card p-6">
          <h2 className="font-display text-xl font-bold">{order.event.title}</h2>
          <p className="mt-1 text-sm text-muted">{eventDate(order.event.startsAt)} · {order.event.venue.name}, {order.event.venue.city}</p>
          <ul className="mt-6 divide-y divide-line text-sm">
            {(seats.length ? seats : order.seatLabels.map((label) => ({ label, tier: null, priceCents: null }))).map((s) => (
              <li key={s.label} className="flex justify-between py-2.5">
                <span>Seat <strong>{s.label}</strong>{s.tier && <span className="text-muted"> · {s.tier === 'PREMIUM' ? 'Premium' : 'Standard'}</span>}</span>
                {s.priceCents !== null && <span>{money(s.priceCents)}</span>}
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-sm">
            <div className="flex justify-between text-muted"><dt>Tickets</dt><dd>{money(order.subtotalCents)}</dd></div>
            <div className="flex justify-between text-muted"><dt>Booking fees</dt><dd>{money(order.feeCents)}</dd></div>
            <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{money(order.totalCents)}</dd></div>
          </dl>
          {order.payments.length > 0 && !closed && (
            <p className="mt-4 text-xs text-muted">{order.payments.length} declined attempt(s). Your seats are still held, so you can try again.</p>
          )}
        </section>

        {closed ? (
          <div className="card space-y-4 p-6">
            <p className="text-bad">This hold is {order.status.toLowerCase()} and its seats were released.</p>
            <Link href={`/events/${order.event.slug}`} className="btn-primary w-full">Pick seats again</Link>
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
