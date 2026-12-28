/**
 * Demo data: a buyer, three venues and six upcoming events with some seats
 * already sold. Safe to run repeatedly: without --demo it skips if events exist.
 *
 * The admin login comes from ADMIN_EMAIL and ADMIN_PASSWORD and is updated on
 * every run. Without them no admin is created.
 *
 * With --demo (used by the Vercel build) it adds whichever of the six events are
 * missing, months ahead and with no buyer login, and keeps their dates ahead.
 * It also moves seats that can still be bought from the old dollar prices to rupees.
 * It never changes orders, tickets, buyers or events made in the admin console.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, type Category } from '@prisma/client';
import { syncAdminAccount } from '../src/lib/admin-account';
import { config } from '../src/lib/config';
import { hashPassword } from '../src/lib/auth-hash';
import { buildSeats, slugify } from '../src/lib/seating';
import { ticketCode } from '../src/lib/ticket-code';
import { daysAheadAt, fromLocalTime, toLocalTime } from '../src/lib/timezone';

const prisma = new PrismaClient();
const demo = process.argv.includes('--demo');
/** Demo dates only move once an event is this close, because people hold tickets for them. */
const DEMO_MIN_DAYS_AHEAD = 30;
const FAN_EVENTS = new Set(['stand-up-saturdays', 'jazz-after-dark']);

const day = 86_400_000;
const VENUE_ZONE = 'Asia/Kolkata';
/** When an event starts, on the venue's clock, whatever zone this script runs in. */
const startOf = (spec: EventSpec) =>
  daysAheadAt(new Date(Date.now()), demo ? spec.demoDaysAhead : spec.daysAhead, spec.hour, VENUE_ZONE, spec.weekday);

const VENUES = {
  hall: { name: 'Lumen Concert Hall', city: 'Bengaluru', address: '12 MG Road', rows: 10, seatsPerRow: 16 },
  club: { name: 'The Basement Club', city: 'Mumbai', address: '4 Linking Road, Bandra', rows: 6, seatsPerRow: 12 },
  arena: { name: 'Riverside Arena', city: 'Delhi', address: 'Gate 3, Yamuna Sports Complex', rows: 12, seatsPerRow: 20 },
};

type EventSpec = {
  title: string; subtitle: string; description: string; category: Category; venue: keyof typeof VENUES;
  /** Days from today in the local seed, and on the live demo. */
  daysAhead: number; demoDaysAhead: number; hour: number;
  /** Moves the date on to this day of the week: 0 is Sunday, 6 is Saturday. */
  weekday?: number;
  /** Prices in paise, and the dollar-era amounts (in cents) they replace on the live site. */
  standard: number; premium: number; old: { standard: number; premium: number };
  premiumRows: number; hue: number; soldShare: number;
};

const EVENTS: EventSpec[] = [
  {
    title: 'Midnight Frequencies', subtitle: 'Live electronic set with full light show', category: 'CONCERT', venue: 'hall',
    description: 'A two-hour live electronic performance built around analogue synths, a string quartet and a reactive light rig. Doors open 60 minutes before the show.',
    daysAhead: 6, demoDaysAhead: 365, hour: 20, standard: 79900, premium: 199900, old: { standard: 2500, premium: 6000 }, premiumRows: 2, hue: 265, soldShare: 0.35,
  },
  {
    title: 'Stand-Up Saturdays', subtitle: 'Five comics, one mic, zero filter', category: 'COMEDY', venue: 'club',
    description: 'A rotating line-up of touring and local comedians. Expect crowd work, new material and at least one bit that should not have worked but did. 18+.',
    daysAhead: 3, demoDaysAhead: 215, hour: 21, weekday: 6, standard: 49900, premium: 99900, old: { standard: 1200, premium: 2500 }, premiumRows: 1, hue: 32, soldShare: 0.55,
  },
  {
    title: 'The Glass Orchard', subtitle: 'A new play in two acts', category: 'THEATRE', venue: 'hall',
    description: 'Three siblings return to the family orchard the summer it is due to be sold. A funny, sharp drama about inheritance and the stories families tell themselves.',
    daysAhead: 12, demoDaysAhead: 305, hour: 19, standard: 59900, premium: 149900, old: { standard: 1800, premium: 4200 }, premiumRows: 3, hue: 150, soldShare: 0.2,
  },
  {
    title: 'City Derby Night', subtitle: 'League fixture under the lights', category: 'SPORTS', venue: 'arena',
    description: 'The season’s biggest rivalry. Premium rows sit pitch-side with a complimentary drink. Gates open two hours before kick-off.',
    daysAhead: 9, demoDaysAhead: 245, hour: 19, standard: 69900, premium: 249900, old: { standard: 1500, premium: 5500 }, premiumRows: 2, hue: 205, soldShare: 0.6,
  },
  {
    title: 'Build Systems Summit', subtitle: 'One day of talks on shipping software', category: 'CONFERENCE', venue: 'arena',
    description: 'Practitioner talks on distributed systems, developer tooling and on-call culture, plus hallway-track time. Lunch included with every ticket.',
    daysAhead: 20, demoDaysAhead: 335, hour: 9, standard: 249900, premium: 499900, old: { standard: 4900, premium: 9900 }, premiumRows: 3, hue: 190, soldShare: 0.15,
  },
  {
    title: 'Jazz After Dark', subtitle: 'Late-night quartet session', category: 'CONCERT', venue: 'club',
    description: 'An intimate late set of standards and originals. Small room, big sound. Table service runs throughout.',
    daysAhead: 15, demoDaysAhead: 275, hour: 22, standard: 79900, premium: 149900, old: { standard: 1600, premium: 3200 }, premiumRows: 2, hue: 340, soldShare: 0.4,
  },
];

async function main() {
  const admin = await syncAdminAccount(prisma, process.env);
  console.log(admin ? 'Admin account is up to date.' : 'No admin account: set ADMIN_EMAIL and ADMIN_PASSWORD to create one.');

  if (demo) {
    await refreshDemoDates();
    await repriceDemoEvents();
  } else if ((await prisma.event.count()) > 0) {
    console.log('Seed skipped: events already exist.');
    return;
  }

  const fan = demo ? null : await prisma.user.upsert({
    where: { email: 'fan@demo.test' },
    update: {},
    create: { email: 'fan@demo.test', name: 'Sam Fan', passwordHash: await hashPassword('fan-demo-123') },
  });
  // Owns the pre-sold seats. Its password hash is not a valid scrypt string, so nobody can sign in as it.
  const crowd = await prisma.user.upsert({
    where: { email: 'crowd@demo.test' },
    update: {},
    create: { email: 'crowd@demo.test', name: 'Other buyers', passwordHash: 'disabled' },
  });

  let created = 0;
  for (const spec of EVENTS) if (await createDemoEvent(spec, crowd.id, fan?.id, admin?.id)) created += 1;
  console.log(`Seeded ${created} event(s).${fan ? ' Demo buyer: fan@demo.test / fan-demo-123' : ''}`);
}

/**
 * Demo events are found by their exact slug. Events made in the admin console
 * always get a random ending, so they can never match. Only dates change here:
 * a demo event that was cancelled or unpublished stays that way.
 */
async function refreshDemoDates() {
  // Earlier versions stored 8 PM in the build server's zone (UTC). Keep the date and put it back on the venue's clock.
  const first = await prisma.event.findUnique({ where: { slug: 'midnight-frequencies' }, include: { venue: true } });
  if (first && !toLocalTime(first.startsAt, first.venue.timezone).endsWith('T20:00')) {
    const startsAt = fromLocalTime(`${first.startsAt.toISOString().slice(0, 10)}T20:00`, first.venue.timezone)!;
    await prisma.event.update({ where: { id: first.id }, data: { startsAt } });
    console.log('Corrected Midnight Frequencies to 8 PM at the venue.');
  }

  // Move every demo event on sale once any of them gets close, so their dates stay spread out.
  const onSale = await prisma.event.findMany({
    where: { slug: { in: EVENTS.map((e) => slugify(e.title)) }, status: 'ON_SALE' },
    select: { id: true, slug: true, startsAt: true },
  });
  if (!onSale.some((e) => e.startsAt.getTime() < Date.now() + DEMO_MIN_DAYS_AHEAD * day)) return;
  await prisma.$transaction(onSale.map((e) => {
    const spec = EVENTS.find((s) => slugify(s.title) === e.slug)!;
    return prisma.event.update({ where: { id: e.id }, data: { startsAt: startOf(spec) } });
  }));
  console.log(`Moved ${onSale.length} demo event(s) further ahead.`);
}

/**
 * Moves demo events from the old dollar prices to rupees, all or nothing. An amount
 * changes only while it is still exactly the old one, so running again does nothing.
 * Sold seats and live holds keep the price their buyer was shown. An expired hold can
 * be sold again (see createHold), so it counts as unsold. A live hold that is later
 * released still has the old price, and the next run picks it up.
 */
async function repriceDemoEvents() {
  const changed = await prisma.$transaction(async (tx) => {
    let events = 0;
    let seats = 0;
    for (const spec of EVENTS) {
      const slug = slugify(spec.title);
      // The event goes first: payments also lock the event before its seats.
      const standard = await tx.event.updateMany({ where: { slug, standardPriceCents: spec.old.standard }, data: { standardPriceCents: spec.standard } });
      const premium = await tx.event.updateMany({ where: { slug, premiumPriceCents: spec.old.premium }, data: { premiumPriceCents: spec.premium } });
      if (standard.count || premium.count) events += 1;

      const event = await tx.event.findUnique({ where: { slug }, select: { id: true, standardPriceCents: true, premiumPriceCents: true } });
      if (!event) continue;
      const tiers = [
        { tier: 'STANDARD' as const, from: spec.old.standard, to: spec.standard, now: event.standardPriceCents },
        { tier: 'PREMIUM' as const, from: spec.old.premium, to: spec.premium, now: event.premiumPriceCents },
      ];
      for (const { tier, from, to, now } of tiers) {
        if (now !== to) continue; // someone set a price of their own
        // One UPDATE that checks and changes each seat together, so a seat being held right now cannot slip through.
        const updated = await tx.eventSeat.updateMany({
          where: { eventId: event.id, tier, priceCents: from, OR: [{ status: 'AVAILABLE' }, { status: 'HELD', heldUntil: { lte: new Date() } }] },
          data: { priceCents: to },
        });
        seats += updated.count;
      }
    }
    return { events, seats };
  }, { maxWait: 20_000, timeout: 60_000 });
  if (changed.events || changed.seats) console.log(`Moved ${changed.events} demo event(s) and ${changed.seats} unsold seat(s) to rupee prices.`);
}

/** Creates one event with its seats and some sales, all or nothing. Returns false if it already exists. */
async function createDemoEvent(spec: EventSpec, crowdId: string, fanId?: string, adminId?: string): Promise<boolean> {
  const slug = slugify(spec.title);
  return prisma.$transaction(async (tx) => {
    // Venues have no unique key, so two seeds running at once take turns here.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seatline-seed'))`;
    if (await tx.event.findUnique({ where: { slug }, select: { id: true } })) return false;
    const place = VENUES[spec.venue];
    const venue = await tx.venue.findFirst({ where: { name: place.name, city: place.city }, orderBy: { id: 'asc' } })
      ?? await tx.venue.create({ data: place });

    const event = await tx.event.create({
      data: {
        slug, title: spec.title, subtitle: spec.subtitle, description: spec.description, category: spec.category,
        venueId: venue.id, startsAt: startOf(spec), hue: spec.hue,
        standardPriceCents: spec.standard, premiumPriceCents: spec.premium, premiumRows: spec.premiumRows,
      },
    });
    const seats = buildSeats({
      rows: venue.rows, seatsPerRow: venue.seatsPerRow, premiumRows: spec.premiumRows,
      standardPriceCents: spec.standard, premiumPriceCents: spec.premium,
    }).map((s) => ({ ...s, id: randomUUID(), eventId: event.id }));

    // Pre-sell a share of seats in small groups so the seat maps look lived-in.
    const toSell = seats.filter((_, i) => pseudoRandom(slug, i) < spec.soldShare);
    const now = new Date();
    const sales = [];
    for (let i = 0; i < toSell.length; i += 4) {
      // The local demo buyer gets one small order at two events; everything else belongs to the crowd.
      const forFan = i === 0 && fanId !== undefined && FAN_EVENTS.has(slug);
      const group = toSell.slice(i, i + (forFan ? 2 : 4));
      const subtotalCents = group.reduce((sum, seat) => sum + seat.priceCents, 0);
      const feeCents = config.bookingFeeCents * group.length;
      sales.push({ id: randomUUID(), key: `seed-${event.id}-${i}`, userId: forFan ? fanId : crowdId, group, subtotalCents, feeCents, totalCents: subtotalCents + feeCents });
    }
    const orderOf = new Map(sales.flatMap((sale) => sale.group.map((seat) => [seat.id, sale.id])));

    // A few bulk inserts, because the live database can be far from the build server.
    await tx.order.createMany({
      data: sales.map(({ id, userId, group, subtotalCents, feeCents, totalCents }) => ({
        id, userId, eventId: event.id, status: 'PAID' as const, paidAt: now, expiresAt: now,
        seatLabels: group.map((s) => s.label), subtotalCents, feeCents, totalCents,
      })),
    });
    await tx.eventSeat.createMany({
      data: seats.map((s) => ({ ...s, orderId: orderOf.get(s.id), status: orderOf.has(s.id) ? 'BOOKED' as const : 'AVAILABLE' as const })),
    });
    await tx.payment.createMany({
      data: sales.map((o) => ({ orderId: o.id, idempotencyKey: o.key, status: 'SUCCEEDED' as const, amountCents: o.totalCents, providerRef: 'seed' })),
    });
    await tx.ticket.createMany({
      data: sales.flatMap((o) => o.group.map((s) => ({ code: ticketCode(), orderId: o.id, eventId: event.id, seatId: s.id, userId: o.userId }))),
    });
    await tx.activity.create({ data: { type: 'event.created', message: `Created "${event.title}"`, eventId: event.id, userId: adminId } });
    return true;
  }, { maxWait: 20_000, timeout: 60_000 });
}

/** Deterministic 0..1 value so reseeding produces the same seat pattern. */
function pseudoRandom(seed: string, i: number): number {
  let h = 2166136261;
  for (const ch of `${seed}:${i}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
