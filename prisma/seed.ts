/**
 * Demo data: a buyer, three venues and six upcoming events with some seats
 * already sold. Safe to run repeatedly; it skips if events already exist.
 *
 * The admin login comes from ADMIN_EMAIL and ADMIN_PASSWORD and is updated on
 * every run. Without them no admin is created.
 *
 * With --demo (used by the Vercel build) it seeds a single event far in the
 * future and no buyer login, and later runs keep that event's date ahead.
 */
import { PrismaClient, type Category } from '@prisma/client';
import { syncAdminAccount } from '../src/lib/admin-account';
import { hashPassword } from '../src/lib/auth-hash';
import { buildSeats, slugify } from '../src/lib/seating';
import { ticketCode } from '../src/lib/ticket-code';
import { fromLocalTime, toLocalTime } from '../src/lib/timezone';

const prisma = new PrismaClient();
const demo = process.argv.includes('--demo');
const DEMO_EVENT = 'midnight-frequencies';
const DEMO_DAYS_AHEAD = 365;

const day = 86_400_000;
const VENUE_ZONE = 'Asia/Kolkata';
/** `hour` o'clock on the venue's clock, whatever zone this script runs in. */
const at = (daysAhead: number, hour: number) => {
  const date = toLocalTime(new Date(Date.now() + daysAhead * day), VENUE_ZONE).slice(0, 10);
  return fromLocalTime(`${date}T${String(hour).padStart(2, '0')}:00`, VENUE_ZONE)!;
};

async function main() {
  const admin = await syncAdminAccount(prisma, process.env);
  console.log(admin ? 'Admin account is up to date.' : 'No admin account: set ADMIN_EMAIL and ADMIN_PASSWORD to create one.');

  if (demo) {
    const moved = await prisma.event.updateMany({
      where: { slug: DEMO_EVENT, startsAt: { lt: at(DEMO_DAYS_AHEAD / 2, 0) } },
      data: { startsAt: at(DEMO_DAYS_AHEAD, 20) },
    });
    if (moved.count) console.log('Moved the demo event a year ahead.');

    // Earlier versions stored 8 PM in the build server's zone (UTC). Keep the date and put it back on the venue's clock.
    const event = await prisma.event.findUnique({ where: { slug: DEMO_EVENT }, include: { venue: true } });
    if (event && !toLocalTime(event.startsAt, event.venue.timezone).endsWith('T20:00')) {
      const startsAt = fromLocalTime(`${event.startsAt.toISOString().slice(0, 10)}T20:00`, event.venue.timezone)!;
      await prisma.event.update({ where: { id: event.id }, data: { startsAt } });
      console.log('Corrected the demo event to 8 PM at the venue.');
    }
  }
  if ((await prisma.event.count()) > 0) {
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
  const fanEvents = new Set(['stand-up-saturdays', 'jazz-after-dark']);

  const [hall, club, arena] = await Promise.all([
    prisma.venue.create({ data: { name: 'Lumen Concert Hall', city: 'Bengaluru', address: '12 MG Road', rows: 10, seatsPerRow: 16 } }),
    prisma.venue.create({ data: { name: 'The Basement Club', city: 'Mumbai', address: '4 Linking Road, Bandra', rows: 6, seatsPerRow: 12 } }),
    prisma.venue.create({ data: { name: 'Riverside Arena', city: 'Delhi', address: 'Gate 3, Yamuna Sports Complex', rows: 12, seatsPerRow: 20 } }),
  ]);

  const allEvents: {
    title: string; subtitle: string; description: string; category: Category; venueId: string;
    startsAt: Date; standard: number; premium: number; premiumRows: number; hue: number; soldShare: number;
  }[] = [
    {
      title: 'Midnight Frequencies', subtitle: 'Live electronic set with full light show', category: 'CONCERT', venueId: hall.id,
      description: 'A two-hour live electronic performance built around analogue synths, a string quartet and a reactive light rig. Doors open 60 minutes before the show.',
      startsAt: at(6, 20), standard: 2500, premium: 6000, premiumRows: 2, hue: 265, soldShare: 0.35,
    },
    {
      title: 'Stand-Up Saturdays', subtitle: 'Five comics, one mic, zero filter', category: 'COMEDY', venueId: club.id,
      description: 'A rotating line-up of touring and local comedians. Expect crowd work, new material and at least one bit that should not have worked but did. 18+.',
      startsAt: at(3, 21), standard: 1200, premium: 2500, premiumRows: 1, hue: 32, soldShare: 0.55,
    },
    {
      title: 'The Glass Orchard', subtitle: 'A new play in two acts', category: 'THEATRE', venueId: hall.id,
      description: 'Three siblings return to the family orchard the summer it is due to be sold. A funny, sharp drama about inheritance and the stories families tell themselves.',
      startsAt: at(12, 19), standard: 1800, premium: 4200, premiumRows: 3, hue: 150, soldShare: 0.2,
    },
    {
      title: 'City Derby Night', subtitle: 'League fixture under the lights', category: 'SPORTS', venueId: arena.id,
      description: 'The season’s biggest rivalry. Premium rows sit pitch-side with a complimentary drink. Gates open two hours before kick-off.',
      startsAt: at(9, 19), standard: 1500, premium: 5500, premiumRows: 2, hue: 205, soldShare: 0.6,
    },
    {
      title: 'Build Systems Summit', subtitle: 'One day of talks on shipping software', category: 'CONFERENCE', venueId: arena.id,
      description: 'Practitioner talks on distributed systems, developer tooling and on-call culture, plus hallway-track time. Lunch included with every ticket.',
      startsAt: at(20, 9), standard: 4900, premium: 9900, premiumRows: 3, hue: 190, soldShare: 0.15,
    },
    {
      title: 'Jazz After Dark', subtitle: 'Late-night quartet session', category: 'CONCERT', venueId: club.id,
      description: 'An intimate late set of standards and originals. Small room, big sound. Table service runs throughout.',
      startsAt: at(15, 22), standard: 1600, premium: 3200, premiumRows: 2, hue: 340, soldShare: 0.4,
    },
  ];

  const events = demo ? allEvents.filter((e) => slugify(e.title) === DEMO_EVENT).map((e) => ({ ...e, startsAt: at(DEMO_DAYS_AHEAD, 20) })) : allEvents;
  const venues = new Map([hall, club, arena].map((v) => [v.id, v]));
  for (const spec of events) {
    const venue = venues.get(spec.venueId)!;
    const event = await prisma.event.create({
      data: {
        slug: slugify(spec.title), title: spec.title, subtitle: spec.subtitle, description: spec.description,
        category: spec.category, venueId: spec.venueId, startsAt: spec.startsAt, hue: spec.hue,
        standardPriceCents: spec.standard, premiumPriceCents: spec.premium, premiumRows: spec.premiumRows,
      },
    });
    const seats = buildSeats({
      rows: venue.rows, seatsPerRow: venue.seatsPerRow, premiumRows: spec.premiumRows,
      standardPriceCents: spec.standard, premiumPriceCents: spec.premium,
    });
    await prisma.eventSeat.createMany({ data: seats.map((s) => ({ ...s, eventId: event.id })) });

    // Pre-sell a share of seats in small groups so the seat maps look lived-in.
    const all = await prisma.eventSeat.findMany({ where: { eventId: event.id }, orderBy: [{ row: 'asc' }, { number: 'asc' }] });
    const toSell = all.filter((_, i) => pseudoRandom(event.slug, i) < spec.soldShare);
    for (let i = 0; i < toSell.length; i += 4) {
      // The demo buyer gets one small order at two events; everything else belongs to the crowd.
      const buyer = i === 0 && fan && fanEvents.has(event.slug) ? fan : crowd;
      const group = toSell.slice(i, i + (buyer === fan ? 2 : 4));
      const subtotal = group.reduce((s, seat) => s + seat.priceCents, 0);
      const fee = 150 * group.length;
      const order = await prisma.order.create({
        data: {
          userId: buyer.id, eventId: event.id, status: 'PAID', paidAt: new Date(), expiresAt: new Date(),
          seatLabels: group.map((s) => s.label), subtotalCents: subtotal, feeCents: fee, totalCents: subtotal + fee,
          payments: { create: { idempotencyKey: `seed-${event.id}-${i}`, status: 'SUCCEEDED', amountCents: subtotal + fee, providerRef: 'seed' } },
        },
      });
      await prisma.eventSeat.updateMany({ where: { id: { in: group.map((s) => s.id) } }, data: { status: 'BOOKED', orderId: order.id } });
      await prisma.ticket.createMany({
        data: group.map((s) => ({ code: ticketCode(), orderId: order.id, eventId: event.id, seatId: s.id, userId: buyer.id })),
      });
    }
    await prisma.activity.create({ data: { type: 'event.created', message: `Created "${event.title}"`, eventId: event.id, userId: admin?.id } });
  }
  console.log(`Seeded ${events.length} event(s).${fan ? ' Demo buyer: fan@demo.test / fan-demo-123' : ''}`);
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
