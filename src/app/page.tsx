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
      <section className="grid gap-x-12 gap-y-3 py-6 md:grid-cols-[1.6fr_1fr] md:items-end md:py-9">
        <h1 className="display text-[min(1.5rem,6.2vw)] text-balance md:text-5xl">Pick the seat. Hold it. You’re in.</h1>
        <div className="md:text-lg">
          <p>Live seat maps, guaranteed holds while you pay, and QR tickets the moment checkout finishes.</p>
          <Link href="/organiser" className="link inline-block py-1.5">See the organiser view</Link>
        </div>
      </section>

      <div className="mb-6 flex flex-col gap-3 border-t-4 border-ink pt-4 md:mb-8 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Categories" className="flex flex-wrap gap-2">
          <Link href={qs()} aria-current={!category ? 'true' : undefined} className={`chip ${!category ? 'chip-active' : ''}`}>All</Link>
          {CATEGORIES.map((c) => (
            <Link key={c} href={qs(c)} aria-current={category === c ? 'true' : undefined} className={`chip ${category === c ? 'chip-active' : ''}`}>{categoryLabel[c]}</Link>
          ))}
        </nav>
        <form action="/" className="lg:w-80">
          {category && <input type="hidden" name="category" value={category} />}
          <input name="q" defaultValue={q} placeholder="Search events, venues, cities" className="input" aria-label="Search events" />
        </form>
      </div>

      {events.length === 0 ? (
        <div className="card p-5 md:p-8">
          <h2 className="display text-xl md:text-2xl">No events found</h2>
          <p className="mt-3 max-w-prose">
            {q || category
              ? <>No upcoming {category && categoryLabel[category] ? `${categoryLabel[category].toLowerCase()} ` : ''}events match{q ? <> <strong className="wrap-break-word">“{q}”</strong></> : ' that'}. Try another search or see everything that’s on sale.</>
              : 'No events are on sale right now. Check back soon.'}
          </p>
          {(q || category) && <Link href="/" className="btn-primary mt-5">Clear filters</Link>}
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((e) => <EventCard key={e.id} {...e} />)}
        </div>
      )}
    </>
  );
}
