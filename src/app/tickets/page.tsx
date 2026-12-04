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
      include: { event: { select: { title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  return (
    <div className="mx-auto max-w-3xl pt-10">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">My tickets</h1>

      {pending.map((o) => (
        <div key={o.id} className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/10 p-4 text-sm">
          <span>Unpaid hold: <strong>{o.event.title}</strong> · {o.seatLabels.join(', ')}</span>
          <Link href={`/checkout/${o.id}`} className="btn-primary !py-1.5">Finish checkout</Link>
        </div>
      ))}

      <div className="mt-8 space-y-4">
        {tickets.length === 0 ? (
          <div className="card p-10 text-center text-muted">
            No upcoming tickets yet. <Link href="/" className="text-accent underline">Find an event</Link>
          </div>
        ) : (
          await Promise.all(tickets.sort(byEventThenSeat).map(async (t) => (
            <TicketCard key={t.id} code={t.code} seat={t.seat.label} tier={t.seat.tier} checkedInAt={t.checkedInAt} event={t.event} holder={user.name} />
          )))
        )}
      </div>

      {history.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-3 font-display text-lg font-bold">Order history</h2>
          <div className="card divide-y divide-line text-sm">
            {history.map((o) => (
              <Link key={o.id} href={o.status === 'PENDING' ? `/checkout/${o.id}` : `/orders/${o.id}`} className="flex items-center justify-between gap-4 p-4 hover:bg-white/[.02]">
                <div>
                  <div className="font-medium">{o.event.title}</div>
                  <div className="text-muted">{o.seatLabels.join(', ')} · {eventDate(o.createdAt)}</div>
                </div>
                <div className="text-right">
                  <div>{money(o.totalCents)}</div>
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
  const tone = status === 'PAID' ? 'bg-ok/15 text-ok' : status === 'PENDING' ? 'bg-accent/15 text-accent' : 'bg-white/5 text-muted';
  return <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone}`}>{status}</span>;
}
