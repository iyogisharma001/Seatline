import type { CSSProperties } from 'react';
import { dateParts, leadInk } from '@/lib/format';

/** Sizes a title so its longest word always fits its column. A wide capital is up to 1.06em. */
function fitTitle(title: string): CSSProperties {
  const longest = Math.max(4, ...title.split(/[\s-]+/).map((word) => word.length));
  return { fontSize: `min(var(--title-max), calc(100cqw / ${(longest * 1.06).toFixed(2)}))` };
}

/** The event as a two-ink gig poster, across the full width of its page. */
export function Poster({ hue, startsAt, timeZone, title, subtitle }: { hue: number; startsAt: Date; timeZone: string; title: string; subtitle: string }) {
  const { day, month, monthShort, year, weekday, weekdayShort, time, zone } = dateParts(startsAt, timeZone);
  const edge = 'max(var(--spacing) * 12, (100vw - 80rem) / 2 + var(--spacing) * 12)';
  return (
    <div className="bill bill-wide mx-[calc(50%-50vw)] grid md:min-h-64 md:grid-cols-[3fr_1fr]" data-lead={leadInk(hue)} style={{ '--edge': edge } as CSSProperties}>
      <div className="flex flex-col justify-between gap-3 px-4 pt-3.5 pb-5 md:gap-5 md:py-6 md:pr-8 md:pl-(--edge)">
        <p className="font-semibold md:text-lg">{subtitle}</p>
        <div className="@container">
          <h1 className="display text-balance wrap-break-word [--title-max:3rem] md:[--title-max:5rem]" style={fitTitle(title)}>{title}</h1>
        </div>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-6 pb-4 md:flex-col md:items-start md:py-6 md:pr-2 md:pl-8 lg:pr-6 lg:pl-14">
        <p className="display text-base md:hidden">{weekdayShort} {day} {monthShort} {year}</p>
        <p className="display text-6xl max-md:hidden">{day}<span className="mt-1 block text-base lg:text-xl">{month} <span className="block">{year}</span></span></p>
        <p className="display text-base md:text-lg lg:text-2xl"><span className="block font-sans text-lg font-semibold tracking-normal normal-case [font-stretch:100%] max-md:hidden">{weekday}</span>{time} <span className="font-label text-sm font-semibold tracking-normal [font-stretch:100%] lg:text-base">{zone}</span></p>
      </div>
    </div>
  );
}

/** The same poster cut down to a card. */
export function PosterCard({ hue, startsAt, timeZone, title, short }: { hue: number; startsAt: Date; timeZone: string; title: string; short?: boolean }) {
  const { day, monthShort, year, weekdayShort } = dateParts(startsAt, timeZone);
  return (
    <div className={`bill grid ${short ? 'min-h-30' : 'min-h-44'} grid-cols-[minmax(0,1fr)_5.5rem]`} data-lead={leadInk(hue)}>
      <div className="flex items-end p-4 pr-3">
        <div className="@container w-full">
          <h2 className="display wrap-break-word [--title-max:1.75rem]" style={fitTitle(title)}>{title}</h2>
        </div>
      </div>
      <p className="flex flex-col justify-between py-4 pl-4">
        <span className="font-label font-semibold">{weekdayShort}</span>
        <span className="display text-3xl">{day}<span className="block text-base">{monthShort} <span className="block">{year}</span></span></span>
      </p>
    </div>
  );
}
