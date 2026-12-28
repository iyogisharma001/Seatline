import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { publicOverview } from '@/lib/catalog';
import { SalesDashboard } from '@/components/SalesDashboard';

export const metadata = { title: 'Organiser view', description: 'A view-only look at the Seatline sales dashboard.' };

/** Anyone can open this page, so visitors share one set of figures instead of each running the queries. */
const cachedOverview = unstable_cache(publicOverview, ['organiser-overview'], { revalidate: 60 });

const statusLabel = { ON_SALE: 'On sale', CANCELLED: 'Cancelled' };

export default async function OrganiserPage() {
  await connection(); // never at build time, when there may be no database
  const { rows, totals } = await cachedOverview();
  return (
    <div className="space-y-8 pt-8">
      <div>
        <h1 className="display text-xl md:text-2xl">Organiser view</h1>
        <p className="mt-3 max-w-prose">
          This is the sales dashboard an organiser sees, for the six demo events. It is view only. The real console also creates events,
          changes their status and checks tickets in at the door.
        </p>
        <p className="mt-2 text-sm text-muted">
          Figures refresh about once a minute. Includes sales from before prices moved to rupees.
        </p>
      </div>
      <SalesDashboard rows={rows} totals={totals} status={(e) => statusLabel[e.status]} />
    </div>
  );
}
