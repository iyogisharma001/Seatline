export function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export function eventDate(date: Date | string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(date));
}

/** The parts of a date as a poster sets them: 30 / December / 2026 / Wednesday / 8:00 PM. */
export function dateParts(date: Date | string) {
  const d = new Date(date);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options).format(d);
  return {
    day: String(d.getDate()),
    month: part({ month: 'long' }),
    monthShort: part({ month: 'short' }),
    year: part({ year: 'numeric' }),
    weekday: part({ weekday: 'long' }),
    weekdayShort: part({ weekday: 'short' }),
    time: part({ hour: 'numeric', minute: '2-digit' }),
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
