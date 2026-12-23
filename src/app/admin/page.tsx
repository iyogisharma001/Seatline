import Link from 'next/link';
import { adminOverview } from '@/lib/catalog';
import { expireStaleOrders } from '@/lib/booking';
import { eventDate, money, timeAgo } from '@/lib/format';
import { EventStatusSelect } from '@/components/EventStatusSelect';
import { pageAdmin } from '@/lib/page-auth';

export const metadata = { title: 'Admin' };

export default async function AdminPage() {
  await pageAdmin('/admin'); // pages check too: layouts are not re-run on every client navigation
  await expireStaleOrders();
  const { rows, totals, activity } = await adminOverview();
  const occupancy = totals.capacity ? Math.round((totals.sold / totals.capacity) * 100) : 0;

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={money(totals.revenueCents)} hint={`${totals.paidOrders} paid orders`} />
        <Stat label="Tickets sold" value={totals.sold.toLocaleString()} hint={`${occupancy}% of ${totals.capacity.toLocaleString()} seats`} />
        <Stat label="Live holds" value={String(totals.held)} hint="seats in someone’s checkout now" />
        <Stat label="Failed / refunded" value={`${totals.failedPayments} / ${totals.refunds}`} hint="declines and late-payment refunds" />
      </div>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left text-xs tracking-wider text-muted uppercase">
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
                <tr key={e.id}>
                  <td className="p-4">
                    <Link href={`/events/${e.slug}`} className="font-medium hover:text-accent">{e.title}</Link>
                    <div className="text-xs text-muted">{eventDate(e.startsAt)} · {e.venue.name}</div>
                  </td>
                  <td className="w-64 p-4">
                    <div className="flex h-2 overflow-hidden rounded-full bg-white/5" aria-label={`${e.booked} sold, ${e.held} held of ${e.total}`}>
                      <div className="bg-accent" style={{ width: `${pct(e.booked)}%` }} />
                      <div className="bg-accent/35" style={{ width: `${pct(e.held)}%` }} />
                    </div>
                    <div className="mt-1.5 text-xs text-muted">{e.booked} sold · {e.held} held · {e.available} free</div>
                  </td>
                  <td className="p-4 text-right tabular-nums">{money(e.revenueCents)}</td>
                  <td className="p-4 text-right tabular-nums">{e.checkedIn} / {e.booked}</td>
                  <td className="p-4"><EventStatusSelect eventId={e.id} status={e.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-3 font-display text-lg font-bold">Recent activity</h2>
        <ul className="card divide-y divide-line text-sm">
          {activity.length === 0 && <li className="p-4 text-muted">Nothing yet.</li>}
          {activity.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <span><code className="mr-3 rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-accent">{a.type}</code>{a.message}</span>
              <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs tracking-wider text-muted uppercase">{label}</div>
      <div className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted">{hint}</div>
    </div>
  );
}
