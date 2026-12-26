import Link from 'next/link';
import { PosterCard } from './Poster';
import { categoryLabel, dateParts, money } from '@/lib/format';

type Props = {
  slug: string; title: string; subtitle: string; category: string; startsAt: Date; hue: number;
  venue: { name: string; city: string; timezone: string };
  standardPriceCents: number; premiumPriceCents: number; total: number; available: number;
};

export function EventCard(e: Props) {
  const { time, zone } = dateParts(e.startsAt, e.venue.timezone);
  const share = e.total ? e.available / e.total : 0;
  const scarcity = e.available === 0 ? 'Sold out' : share < 0.25 ? `Only ${e.available} left` : `${e.available} seats left`;
  return (
    <Link href={`/events/${e.slug}`} className="group flex flex-col bg-surface outline-offset-0 outline-ink hover:outline-3">
      <PosterCard hue={e.hue} startsAt={e.startsAt} timeZone={e.venue.timezone} title={e.title} />
      <div className="flex flex-1 flex-col justify-between gap-4 p-4">
        <div>
          <p className="font-semibold group-hover:underline">{e.subtitle}</p>
          <p className="mt-1 text-sm text-muted">{categoryLabel[e.category]} at {e.venue.name}, {e.venue.city}</p>
        </div>
        <div className="flex items-end justify-between gap-3 border-t border-line pt-3">
          <div>
            <p>{time} {zone}</p>
            <p className={`text-sm ${share < 0.25 ? 'bg-accent-2 px-1.5 font-semibold' : 'text-muted'}`}>{scarcity}</p>
          </div>
          <p className="text-right"><span className="text-sm text-muted">from </span><span className="display text-xl tabular-nums">{money(Math.min(e.standardPriceCents, e.premiumPriceCents))}</span></p>
        </div>
      </div>
    </Link>
  );
}
