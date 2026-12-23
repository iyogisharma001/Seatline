export function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export function eventDate(date: Date | string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(date));
}

export function shortDate(date: Date | string): { month: string; day: string } {
  const d = new Date(date);
  return {
    month: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(d).toUpperCase(),
    day: String(d.getDate()),
  };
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
