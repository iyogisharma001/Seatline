/** A wall-clock time with no zone, as an <input type="datetime-local"> sends it. */
export const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** The wall clock at `timeZone` for an instant, as YYYY-MM-DDTHH:mm. */
export function toLocalTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/**
 * The instant when a clock at `timeZone` shows `local`. Returns null when no
 * clock ever shows it: an invalid date, or an hour skipped by daylight saving.
 * An hour that happens twice means the first one.
 */
export function fromLocalTime(local: string, timeZone: string): Date | null {
  if (!LOCAL_TIME.test(local)) return null;
  const asUtc = Date.parse(`${local}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  // The zone's offsets a day either side cover any clock change near this time.
  const candidates = [-1, 1].map((days) => {
    const nearby = new Date(asUtc + days * 86_400_000);
    const offset = Date.parse(`${toLocalTime(nearby, timeZone)}:00Z`) - Math.floor(nearby.getTime() / 60_000) * 60_000;
    return asUtc - offset;
  });
  const match = candidates.sort((a, b) => a - b).find((t) => toLocalTime(new Date(t), timeZone) === local);
  return match === undefined ? null : new Date(match);
}

/**
 * `hour` o'clock at `timeZone`, `daysAhead` days after `from`. With a `weekday`
 * (0 is Sunday) it is the first such day on or after that date.
 */
export function daysAheadAt(from: Date, daysAhead: number, hour: number, timeZone: string, weekday?: number): Date {
  const date = new Date(`${toLocalTime(from, timeZone).slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + daysAhead);
  if (weekday !== undefined) date.setUTCDate(date.getUTCDate() + ((weekday - date.getUTCDay() + 7) % 7));
  return fromLocalTime(`${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00`, timeZone)!;
}

/** A short zone name such as IST or EST. Each English locale only knows its own region's names. */
export function zoneLabel(date: Date, timeZone: string): string {
  const names = ['en-US', 'en-IN', 'en-GB', 'en-AU'].map((locale) =>
    new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' }).formatToParts(date).find((p) => p.type === 'timeZoneName')!.value);
  return names.find((name) => !/^(GMT|UTC)[+-]/.test(name)) ?? names[0];
}
