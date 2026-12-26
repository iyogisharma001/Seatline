import { prisma } from '@/lib/db';
import { pageAdmin } from '@/lib/page-auth';
import { NewEventForm } from '@/components/NewEventForm';

export const metadata = { title: 'New event' };

export default async function NewEventPage() {
  await pageAdmin('/admin/events/new');
  const venues = await prisma.venue.findMany({ orderBy: { name: 'asc' } });
  return (
    <div className="mx-auto max-w-2xl">
      <h2 className="mb-6 display text-lg">Create an event</h2>
      <NewEventForm venues={venues.map((v) => ({ id: v.id, label: `${v.name}, ${v.city} (${v.rows * v.seatsPerRow} seats)`, rows: v.rows, timezone: v.timezone }))} />
    </div>
  );
}
