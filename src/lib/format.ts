import { zoneLabel } from './timezone';

/** The highest price one seat can have: ₹1,00,000. */
export const MAX_PRICE_PAISE = 10_000_000;

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger' });

/** Amounts are stored in paise: 199900 is ₹1,999 and 6150 is ₹61.50. */
export function money(paise: number): string {
  return rupees.format(paise / 100);
}

/** "₹799 to ₹1,999", or a single price when both tiers cost the same. */
export function priceRange(event: { standardPriceCents: number; premiumPriceCents: number }): string {
  const [low, high] = [event.standardPriceCents, event.premiumPriceCents].sort((a, b) => a - b);
  return low === high ? money(low) : `${money(low)} to ${money(high)}`;
}

/** One or two sentences about an event for link previews and search results. */
export function eventSummary(event: {
  subtitle: string; status: string; startsAt: Date; standardPriceCents: number; premiumPriceCents: number; venue: { name: string; city: string; timezone: string };
}): string {
  const about = event.subtitle && (/[.!?]$/.test(event.subtitle) ? event.subtitle : `${event.subtitle}.`);
  const facts = `${eventDate(event.startsAt, event.venue.timezone)} at ${event.venue.name}, ${event.venue.city}.`;
  return [event.status === 'CANCELLED' ? 'This event has been cancelled.' : `${priceRange(event)}.`, facts, about].filter(Boolean).join(' ');
}

/** A date on the venue's clock, whatever zone the server runs in. */
export function eventDate(date: Date | string, timeZone: string): string {
  const d = new Date(date);
  const text = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(d);
  return `${text} ${zoneLabel(d, timeZone)}`;
}

/** The parts of a date as a poster sets them: 30 / December / 2026 / Wednesday / 8:00 PM / IST. */
export function dateParts(date: Date | string, timeZone: string) {
  const d = new Date(date);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone, ...options }).format(d);
  return {
    day: part({ day: 'numeric' }),
    month: part({ month: 'long' }),
    monthShort: part({ month: 'short' }),
    year: part({ year: 'numeric' }),
    weekday: part({ weekday: 'long' }),
    weekdayShort: part({ weekday: 'short' }),
    time: part({ hour: 'numeric', minute: '2-digit' }),
    zone: zoneLabel(d, timeZone),
  };
}

/** Posters print in two inks. The event's hue decides which one leads: warm hues orange, cool ones teal. */
export function leadInk(hue: number): 'orange' | 'teal' {
  return hue >= 90 && hue < 230 ? 'teal' : 'orange';
}

export function timeAgo(date: Date | string): string {
  const seconds = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export const categoryLabel: Record<string, string> = {
  CONCERT: 'Concert', COMEDY: 'Comedy', THEATRE: 'Theatre', SPORTS: 'Sports', CONFERENCE: 'Conference',
};
