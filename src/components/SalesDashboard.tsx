import Link from 'next/link';
import { eventDate, money } from '@/lib/format';

export type SalesRow = {
  slug: string; title: string; startsAt: Date | string; venue: { name: string; timezone: string };
  total: number; booked: number; held: number; available: number; revenueCents: number; checkedIn: number;
};
export type SalesTotals = {
  revenueCents: number; sold: number; capacity: number; held: number; paidOrders: number; failedPayments: number; refunds: number;
};

/** The sales figures shared by the admin console and the public organiser view. The caller decides what goes in the status column. */
export function SalesDashboard<Row extends SalesRow>({ rows, totals, status }: {
  rows: Row[]; totals: SalesTotals; status: (row: Row) => React.ReactNode;
}) {
  const occupancy = totals.capacity ? Math.round((totals.sold / totals.capacity) * 100) : 0;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={money(totals.revenueCents)} hint={`${totals.paidOrders} paid orders`} />
        <Stat label="Tickets sold" value={totals.sold.toLocaleString()} hint={`${occupancy}% of ${totals.capacity.toLocaleString()} seats`} />
        <Stat label="Live holds" value={String(totals.held)} hint="seats in someone’s checkout now" />
        <Stat label="Failed / refunded" value={`${totals.failedPayments} / ${totals.refunds}`} hint="declines and late-payment refunds" />
      </div>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left font-label text-sm text-muted">
            <tr>
              <th className="p-4 font-medium">Event</th>
              <th className="p-4 font-medium">Sales</th>
              <th className="p-4 text-right font-medium">Revenue</th>
              <th className="p-4 text-right font-medium">Checked in</th>
              <th className="p-4 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((e) => {
              const pct = (n: number) => (e.total ? (n / e.total) * 100 : 0);
              return (
                <tr key={e.slug}>
                  <td className="p-4">
                    <Link href={`/events/${e.slug}`} className="font-semibold link">{e.title}</Link>
                    <div className="text-xs text-muted">{eventDate(e.startsAt, e.venue.timezone)}, {e.venue.name}</div>
                  </td>
                  <td className="w-64 p-4">
                    <div className="flex h-2 overflow-hidden bg-canvas inset-ring inset-ring-ink" aria-label={`${e.booked} sold, ${e.held} held of ${e.total}`}>
                      <div className="bg-accent" style={{ width: `${pct(e.booked)}%` }} />
                      <div className="bg-accent-2" style={{ width: `${pct(e.held)}%` }} />
                    </div>
                    <div className="mt-1.5 text-xs text-muted">{e.booked} sold, {e.held} held, {e.available} free</div>
                  </td>
                  <td className="p-4 text-right tabular-nums">{money(e.revenueCents)}</td>
                  <td className="p-4 text-right tabular-nums">{e.checkedIn} / {e.booked}</td>
                  <td className="p-4">{status(e)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card p-5">
      <div className="font-label text-sm text-muted">{label}</div>
      <div className="mt-2 display text-2xl tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted">{hint}</div>
    </div>
  );
}
