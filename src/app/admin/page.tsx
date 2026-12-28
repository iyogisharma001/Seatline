import { adminOverview } from '@/lib/catalog';
import { expireStaleOrders } from '@/lib/booking';
import { timeAgo } from '@/lib/format';
import { EventStatusSelect } from '@/components/EventStatusSelect';
import { SalesDashboard } from '@/components/SalesDashboard';
import { pageAdmin } from '@/lib/page-auth';

export const metadata = { title: 'Admin' };

export default async function AdminPage() {
  await pageAdmin('/admin'); // pages check too: layouts are not re-run on every client navigation
  await expireStaleOrders();
  const { rows, totals, activity } = await adminOverview();

  return (
    <div className="space-y-8">
      <SalesDashboard rows={rows} totals={totals} status={(e) => <EventStatusSelect eventId={e.id} status={e.status} />} />

      <section>
        <h2 className="mb-3 display text-base">Recent activity</h2>
        <ul className="card divide-y divide-line text-sm">
          {activity.length === 0 && <li className="p-4 text-muted">Nothing yet.</li>}
          {activity.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <span><code className="mr-3 bg-canvas px-1.5 py-0.5 text-xs">{a.type}</code>{a.message}</span>
              <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
