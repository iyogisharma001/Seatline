import { zoneLabel } from './timezone';

export function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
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
