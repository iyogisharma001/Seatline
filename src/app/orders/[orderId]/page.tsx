import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/page-auth';
import { money } from '@/lib/format';
import { TicketCard } from '@/components/TicketCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your order' };

export default async function OrderPage({ params, searchParams }: {
  params: Promise<{ orderId: string }>; searchParams: Promise<{ new?: string }>;
}) {
  const { orderId } = await params;
  const { new: isNew } = await searchParams;
  const user = await pageUser(`/orders/${orderId}`);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      event: { include: { venue: true } },
      tickets: { include: { seat: true }, orderBy: { seat: { label: 'asc' } } },
      payments: { where: { status: { in: ['SUCCEEDED', 'REFUNDED'] } }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!order || order.userId !== user.id) notFound();
  if (order.status === 'PENDING') redirect(`/checkout/${order.id}`);

  const payment = order.payments.find((p) => p.status === 'SUCCEEDED');
  const refunded = order.payments.some((p) => p.status === 'REFUNDED');

  return (
    <div className="mx-auto max-w-3xl pt-10">
      {order.status === 'PAID' ? (
        <div className="mb-8">
          {isNew && <p className="mb-2 text-sm font-semibold tracking-widest text-ok uppercase">Payment confirmed</p>}
          <h1 className="font-display text-3xl font-extrabold tracking-tight">You’re going to {order.event.title}!</h1>
          <p className="mt-2 text-muted">
            {order.tickets.length} ticket{order.tickets.length > 1 ? 's' : ''} · paid {money(order.totalCents)}
            {payment?.providerRef && <> · ref <code className="text-xs">{payment.providerRef}</code></>}
          </p>
        </div>
      ) : (
        <div className="mb-8">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Order {order.status.toLowerCase()}</h1>
          <p className="mt-2 text-muted">Seats {order.seatLabels.join(', ')} were released. {refunded ? 'Your payment arrived too late and was refunded.' : 'Nothing was charged.'}</p>
          <Link href={`/events/${order.event.slug}`} className="btn-primary mt-4">Back to the event</Link>
        </div>
      )}

      <div className="space-y-4">
        {await Promise.all([...order.tickets].sort((a, b) => a.seat.label.localeCompare(b.seat.label, 'en', { numeric: true })).map(async (t) => (
          <TicketCard
            key={t.id}
            code={t.code}
            seat={t.seat.label}
            tier={t.seat.tier}
            checkedInAt={t.checkedInAt}
            event={order.event}
            holder={user.name}
          />
        )))}
      </div>
      {order.status === 'PAID' && (
        <div className="mt-8 flex gap-3">
          <Link href="/tickets" className="btn-ghost">All my tickets</Link>
          <Link href="/" className="btn-ghost">Browse more events</Link>
        </div>
      )}
    </div>
  );
}
