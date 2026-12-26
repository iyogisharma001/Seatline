import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/page-auth';
import { eventDate, money } from '@/lib/format';
import { TicketCard } from '@/components/TicketCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'My tickets' };

export default async function TicketsPage() {
  const user = await pageUser('/tickets');
  const now = new Date();
  const [tickets, pending, history] = await Promise.all([
    prisma.ticket.findMany({
      where: { userId: user.id, event: { startsAt: { gt: now } } },
      include: { seat: true, event: { include: { venue: true } } },
      orderBy: [{ event: { startsAt: 'asc' } }, { seat: { label: 'asc' } }],
    }),
    prisma.order.findMany({
      where: { userId: user.id, status: 'PENDING', expiresAt: { gt: now } },
      include: { event: true },
    }),
    prisma.order.findMany({
      where: { userId: user.id },
      include: { event: { select: { title: true, venue: { select: { timezone: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  return (
    <div className="mx-auto max-w-4xl pt-6 md:pt-10">
      <h1 className="display text-2xl md:text-4xl">My tickets</h1>

      {pending.map((o) => (
        <div key={o.id} className="notice-ok mt-6 flex flex-wrap items-center justify-between gap-3">
          <span>Unpaid hold: <strong>{o.event.title}</strong>, seats {o.seatLabels.join(', ')}</span>
          <Link href={`/checkout/${o.id}`} className="btn bg-ink text-canvas hover:bg-canvas hover:text-ink">Finish checkout</Link>
        </div>
      ))}

      <div className="mt-6 space-y-5 md:mt-8">
        {tickets.length === 0 ? (
          <div className="card p-5 md:p-8">
            <h2 className="display text-xl md:text-2xl">No upcoming tickets yet</h2>
            <p className="mt-3 max-w-prose">When you book a seat, your ticket and its QR code show up here, ready for the door.</p>
            <Link href="/" className="btn-primary mt-5">Find an event</Link>
          </div>
        ) : (
          await Promise.all(tickets.sort(byEventThenSeat).map(async (t) => (
            <TicketCard key={t.id} code={t.code} seat={t.seat.label} tier={t.seat.tier} checkedInAt={t.checkedInAt} event={t.event} holder={user.name} />
          )))
        )}
      </div>

      {history.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-3 display text-lg">Order history</h2>
          <div className="divide-y divide-line border-t-4 border-b border-ink border-b-line">
            {history.map((o) => (
              <Link key={o.id} href={o.status === 'PENDING' ? `/checkout/${o.id}` : `/orders/${o.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-surface">
                <div>
                  <div className="font-semibold">{o.event.title}</div>
                  <div className="text-sm text-muted">Seats {o.seatLabels.join(', ')}, ordered {eventDate(o.createdAt, o.event.venue.timezone)}</div>
                </div>
                <div className="text-right">
                  <div className="tabular-nums">{money(o.totalCents)}</div>
                  <StatusPill status={o.status} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function byEventThenSeat(
  a: { event: { startsAt: Date }; seat: { label: string } },
  b: { event: { startsAt: Date }; seat: { label: string } },
) {
  return a.event.startsAt.getTime() - b.event.startsAt.getTime() || a.seat.label.localeCompare(b.seat.label, 'en', { numeric: true });
}

function StatusPill({ status }: { status: string }) {
  const tone = status === 'PAID' ? 'bg-accent' : status === 'PENDING' ? 'bg-accent-2' : 'bg-raised';
  return <span className={`mt-1 inline-block px-2 font-label text-sm font-semibold ${tone}`}>{status}</span>;
}
