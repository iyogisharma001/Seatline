import { prisma } from '@/lib/db';
import { pageAdmin } from '@/lib/page-auth';
import { eventDate } from '@/lib/format';
import { CheckInConsole } from '@/components/CheckInConsole';

export const metadata = { title: 'Door check-in' };

export default async function CheckInPage() {
  await pageAdmin('/admin/check-in');
  const events = await prisma.event.findMany({
    where: { status: { not: 'DRAFT' } },
    orderBy: { startsAt: 'asc' },
    select: { id: true, title: true, startsAt: true, venue: { select: { timezone: true } } },
  });
  return (
    <div className="mx-auto max-w-xl">
      <h2 className="display text-lg">Door check-in</h2>
      <p className="mt-1 mb-6 text-sm text-muted">
        Type the code printed under the QR, or use a USB/Bluetooth barcode scanner. Scanners type the code and press Enter. Each ticket is admitted once.
      </p>
      <CheckInConsole events={events.map((e) => ({ id: e.id, label: `${e.title} · ${eventDate(e.startsAt, e.venue.timezone)}` }))} />
    </div>
  );
}
