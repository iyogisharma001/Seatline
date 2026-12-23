import Link from 'next/link';
import { Poster } from './Poster';
import { categoryLabel, eventDate, money } from '@/lib/format';

type Props = {
  slug: string; title: string; subtitle: string; category: string; startsAt: Date; hue: number;
  venue: { name: string; city: string };
  standardPriceCents: number; premiumPriceCents: number; total: number; available: number;
};

export function EventCard(e: Props) {
  const share = e.total ? e.available / e.total : 0;
  const scarcity = e.available === 0 ? 'Sold out' : share < 0.25 ? `Only ${e.available} left` : `${e.available} seats left`;
  return (
    <Link href={`/events/${e.slug}`} className="group card overflow-hidden transition hover:-translate-y-0.5 hover:border-white/20">
      <Poster hue={e.hue} category={e.category} startsAt={e.startsAt} title={e.title} />
      <div className="space-y-3 p-5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium tracking-wider text-accent uppercase">{categoryLabel[e.category]}</span>
          <span className={share < 0.25 ? 'text-bad' : 'text-muted'}>{scarcity}</span>
        </div>
        <div>
          <h3 className="font-display text-xl font-bold tracking-tight group-hover:text-accent">{e.title}</h3>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted">{e.subtitle}</p>
        </div>
        <div className="flex items-end justify-between border-t border-line pt-3 text-sm">
          <div className="text-zinc-300">
            <div>{eventDate(e.startsAt)}</div>
            <div className="text-muted">{e.venue.name}, {e.venue.city}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-muted">from</div>
            <div className="font-semibold">{money(Math.min(e.standardPriceCents, e.premiumPriceCents))}</div>
          </div>
        </div>
      </div>
    </Link>
  );
}
