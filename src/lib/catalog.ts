import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Category, Prisma } from '@prisma/client';
import { prisma } from './db';
import { buildSeats, slugify } from './seating';
import { DEMO_EVENT_SLUGS } from './demo-events';
import { badRequest, notFound } from './errors';
import { MAX_PRICE_PAISE, money } from './format';
import { fromLocalTime, LOCAL_TIME } from './timezone';

export const CATEGORIES = ['CONCERT', 'COMEDY', 'THEATRE', 'SPORTS', 'CONFERENCE'] as const;

/** Upcoming, on-sale events with live availability counts. */
export async function listEvents(filter: { category?: string; q?: string } = {}) {
  const where: Prisma.EventWhereInput = { status: 'ON_SALE', startsAt: { gt: new Date() } };
  if (filter.category && (CATEGORIES as readonly string[]).includes(filter.category)) where.category = filter.category as Category;
  if (filter.q) {
    where.OR = [
      { title: { contains: filter.q, mode: 'insensitive' } },
      { subtitle: { contains: filter.q, mode: 'insensitive' } },
      { venue: { city: { contains: filter.q, mode: 'insensitive' } } },
      { venue: { name: { contains: filter.q, mode: 'insensitive' } } },
    ];
  }
  const events = await prisma.event.findMany({ where, include: { venue: true }, orderBy: { startsAt: 'asc' } });
  const counts = await seatCounts(events.map((e) => e.id));
  return events.map((e) => ({ ...e, ...(counts.get(e.id) ?? { total: 0, available: 0, booked: 0, held: 0 }) }));
}

export async function seatCounts(eventIds: string[]) {
  const now = new Date();
  const map = new Map<string, { total: number; available: number; booked: number; held: number }>();
  if (!eventIds.length) return map;
  const rows = await prisma.$queryRaw<{ eventId: string; total: number; booked: number; held: number }[]>`
    SELECT "eventId",
      count(*)::int AS total,
      count(*) FILTER (WHERE status = 'BOOKED')::int AS booked,
      count(*) FILTER (WHERE status = 'HELD' AND "heldUntil" > ${now})::int AS held
    FROM "EventSeat" WHERE "eventId" = ANY(${eventIds}) GROUP BY "eventId"`;
  for (const r of rows) map.set(r.eventId, { ...r, available: r.total - r.booked - r.held });
  return map;
}

export async function getEventBySlug(slug: string) {
  const event = await prisma.event.findUnique({ where: { slug }, include: { venue: true } });
  if (!event) throw notFound('Event');
  return event;
}

const START_TIME_HELP = 'must be a local time like 2027-12-24T20:00, or a timestamp with an offset';

/** Paise. The messages are shown to the admin, so they speak in rupees. */
const price = z.coerce.number().int()
  .min(100, `must be at least ${money(100)}`)
  .max(MAX_PRICE_PAISE, `must be at most ${money(MAX_PRICE_PAISE)}`);

export const createEventSchema = z.object({
  title: z.string().trim().min(3).max(80),
  subtitle: z.string().trim().max(120).default(''),
  description: z.string().trim().min(10).max(2000),
  category: z.enum(CATEGORIES),
  venueId: z.string().min(1),
  /** Either a wall-clock time at the venue, or an exact instant with its offset. */
  startsAt: z.union(
    [z.string().regex(LOCAL_TIME, START_TIME_HELP), z.iso.datetime({ offset: true }).transform((s) => new Date(s)), z.date()],
    START_TIME_HELP,
  ),
  standardPriceCents: price,
  premiumPriceCents: price,
  premiumRows: z.coerce.number().int().min(0).max(26).default(2),
  maxPerOrder: z.coerce.number().int().min(1).max(10).default(8),
  hue: z.coerce.number().int().min(0).max(359).default(260),
  status: z.enum(['DRAFT', 'ON_SALE']).default('ON_SALE'),
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

/** Creates an event and materialises one EventSeat per venue seat, atomically. */
export async function createEvent(input: CreateEventInput) {
  const venue = await prisma.venue.findUnique({ where: { id: input.venueId } });
  if (!venue) throw notFound('Venue');
  const startsAt = typeof input.startsAt === 'string' ? fromLocalTime(input.startsAt, venue.timezone) : input.startsAt;
  if (!startsAt) throw badRequest('startsAt: that time does not exist at the venue', 'VALIDATION_ERROR');
  if (startsAt.getTime() <= Date.now()) throw badRequest('startsAt: must be in the future', 'VALIDATION_ERROR');
  const slug = `${slugify(input.title)}-${randomBytes(2).toString('hex')}`;
  const seats = buildSeats({
    rows: venue.rows,
    seatsPerRow: venue.seatsPerRow,
    premiumRows: Math.min(input.premiumRows, venue.rows),
    standardPriceCents: input.standardPriceCents,
    premiumPriceCents: input.premiumPriceCents,
  });
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.create({ data: { ...input, startsAt, slug } });
    await tx.eventSeat.createMany({ data: seats.map((s) => ({ ...s, eventId: event.id })) });
    await tx.activity.create({ data: { type: 'event.created', message: `Created "${event.title}"`, eventId: event.id } });
    return event;
  });
}

/** Adds seat counts, revenue and check-ins to events, with totals over the same events. Only reads. */
async function withSales<E extends { id: string }>(events: E[]) {
  const ids = events.map((e) => e.id);
  const inEvents = { eventId: { in: ids } };
  const [counts, revenue, checkedIn, paidOrders, failedPayments, refunds] = await Promise.all([
    seatCounts(ids),
    prisma.order.groupBy({ by: ['eventId'], where: { ...inEvents, status: 'PAID' }, _sum: { totalCents: true } }),
    prisma.ticket.groupBy({ by: ['eventId'], where: { ...inEvents, checkedInAt: { not: null } }, _count: true }),
    prisma.order.count({ where: { ...inEvents, status: 'PAID' } }),
    prisma.payment.count({ where: { order: inEvents, status: 'FAILED' } }),
    prisma.payment.count({ where: { order: inEvents, status: 'REFUNDED' } }),
  ]);
  const revenueByEvent = new Map(revenue.map((r) => [r.eventId, r._sum.totalCents ?? 0]));
  const checkedInByEvent = new Map(checkedIn.map((c) => [c.eventId, c._count]));

  const rows = events.map((e) => {
    const c = counts.get(e.id) ?? { total: 0, available: 0, booked: 0, held: 0 };
    return { ...e, ...c, revenueCents: revenueByEvent.get(e.id) ?? 0, checkedIn: checkedInByEvent.get(e.id) ?? 0 };
  });
  const totals = rows.reduce(
    (t, r) => ({ revenueCents: t.revenueCents + r.revenueCents, sold: t.sold + r.booked, capacity: t.capacity + r.total, held: t.held + r.held }),
    { revenueCents: 0, sold: 0, capacity: 0, held: 0 },
  );
  return { rows, totals: { ...totals, paidOrders, failedPayments, refunds } };
}

/** Dashboard numbers for the admin console. */
export async function adminOverview() {
  const events = await prisma.event.findMany({ include: { venue: true }, orderBy: { startsAt: 'asc' } });
  const [sales, activity] = await Promise.all([withSales(events), prisma.activity.findMany({ orderBy: { createdAt: 'desc' }, take: 15 })]);
  return { ...sales, activity };
}

/**
 * The same numbers for anyone, signed in or not: demo events only, never drafts, and
 * nothing about buyers. Every field is named here, so a new column cannot leak by itself.
 */
export async function publicOverview() {
  const events = await prisma.event.findMany({
    where: { slug: { in: DEMO_EVENT_SLUGS }, status: { not: 'DRAFT' } },
    select: { id: true, slug: true, title: true, startsAt: true, status: true, venue: { select: { name: true, timezone: true } } },
    orderBy: { startsAt: 'asc' },
  });
  const { rows, totals } = await withSales(events);
  return {
    rows: rows.map((r) => ({
      slug: r.slug, title: r.title, startsAt: r.startsAt.toISOString(), status: r.status as 'ON_SALE' | 'CANCELLED',
      venue: { name: r.venue.name, timezone: r.venue.timezone },
      total: r.total, booked: r.booked, held: r.held, available: r.available, revenueCents: r.revenueCents, checkedIn: r.checkedIn,
    })),
    totals,
  };
}
