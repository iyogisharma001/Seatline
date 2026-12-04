import Link from 'next/link';
import { EventCard } from '@/components/EventCard';
import { CATEGORIES, listEvents } from '@/lib/catalog';
import { categoryLabel } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ category?: string; q?: string }> }) {
  const { category, q } = await searchParams;
  const events = await listEvents({ category, q });
  const qs = (c?: string) => {
    const p = new URLSearchParams();
    if (c) p.set('category', c);
    if (q) p.set('q', q);
    const s = p.toString();
    return s ? `/?${s}` : '/';
  };

  return (
    <>
      <section className="py-14 sm:py-20">
        <p className="mb-3 text-sm font-medium tracking-widest text-accent uppercase">Live events, your exact seat</p>
        <h1 className="max-w-3xl font-display text-4xl font-extrabold tracking-tight sm:text-6xl">
          Pick the seat. Hold it. <span className="text-accent">You’re in.</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Live seat maps, guaranteed holds while you pay, and QR tickets the moment checkout finishes.
        </p>
      </section>

      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <Link href={qs()} className={`chip ${!category ? 'chip-active' : ''}`}>All</Link>
          {CATEGORIES.map((c) => (
            <Link key={c} href={qs(c)} className={`chip ${category === c ? 'chip-active' : ''}`}>{categoryLabel[c]}</Link>
          ))}
        </div>
        <form action="/" className="flex gap-2 sm:w-72">
          {category && <input type="hidden" name="category" value={category} />}
          <input name="q" defaultValue={q} placeholder="Search events, venues, cities" className="input" aria-label="Search events" />
        </form>
      </div>

      {events.length === 0 ? (
        <div className="card p-12 text-center text-muted">
          No upcoming events match that. <Link href="/" className="text-accent underline">Clear filters</Link>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((e) => <EventCard key={e.id} {...e} />)}
        </div>
      )}
    </>
  );
}
