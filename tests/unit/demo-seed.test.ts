import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventDate } from '@/lib/format';
import { testDatabaseUrl } from './test-db';

// The seed looks at every event, so it gets a schema of its own inside the test database.
const schema = `seed_${randomUUID().slice(0, 8)}`;
const urlFor = (name: string) => {
  const url = new URL(testDatabaseUrl());
  url.searchParams.set('schema', name);
  return url.toString();
};
const db = new PrismaClient({ datasourceUrl: urlFor(schema) });
const DAY = 86_400_000;

// ADMIN_* are blank so the run does not depend on the developer's .env. TZ matches Vercel.
const env = { ...process.env, DATABASE_URL: urlFor(schema), TZ: 'UTC', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' };
const run = (args: string[], extra: Record<string, string> = {}) => execFileSync(process.execPath, args, { env: { ...env, ...extra }, encoding: 'utf8' });
const migrate = (extra?: Record<string, string>) => run(['node_modules/prisma/build/index.js', 'migrate', 'deploy'], extra);
/** Runs the real demo seed, optionally with its clock set some days ahead. */
const seed = (daysLater = 0) => run(['node_modules/tsx/dist/cli.mjs', 'prisma/seed.ts', '--demo'], daysLater ? {
  NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`const now=Date.now;Date.now=()=>now()+${daysLater * DAY}`)}`,
} : {});
const weekday = (date: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(date);

const demoEvents = () => db.event.findMany({ where: { NOT: { slug: 'midnight-frequencies-a1b2' } }, orderBy: { slug: 'asc' } });
/** Everything a real person created, exactly as stored. */
const realData = async () => JSON.stringify({
  users: await db.user.findMany({ where: { email: { not: 'crowd@demo.test' } }, orderBy: { id: 'asc' } }),
  orders: await db.order.findMany({ where: { user: { email: { not: 'crowd@demo.test' } } }, include: { payments: true, tickets: true, seats: true }, orderBy: { id: 'asc' } }),
  adminEvent: await db.event.findUnique({ where: { slug: 'midnight-frequencies-a1b2' }, include: { seats: true } }),
});

describe('demo seed on a database that is already live', () => {
  let before: string;

  beforeAll(async () => {
    migrate();
    // Like production today: three venues, one demo event stored as 8 PM UTC, a paid order, and an admin's own event.
    const [hall] = await Promise.all([
      db.venue.create({ data: { name: 'Lumen Concert Hall', city: 'Bengaluru', address: '12 MG Road', rows: 10, seatsPerRow: 16 } }),
      db.venue.create({ data: { name: 'The Basement Club', city: 'Mumbai', address: '4 Linking Road, Bandra', rows: 6, seatsPerRow: 12 } }),
      db.venue.create({ data: { name: 'Riverside Arena', city: 'Delhi', address: 'Gate 3, Yamuna Sports Complex', rows: 12, seatsPerRow: 20 } }),
    ]);
    const date = new Date(Date.now() + 363 * DAY).toISOString().slice(0, 10);
    const event = (slug: string, startsAt: Date) => db.event.create({
      data: {
        slug, title: 'Midnight Frequencies', description: 'x', category: 'CONCERT', venueId: hall.id, startsAt, standardPriceCents: 2500, premiumPriceCents: 6000,
        seats: { create: [1, 2].map((number) => ({ row: 'A', number, label: `A${number}`, tier: 'PREMIUM' as const, priceCents: 6000 })) },
      },
      include: { seats: true },
    });
    const demo = await event('midnight-frequencies', new Date(`${date}T20:00:00Z`));
    // Seats in every state the price change has to tell apart.
    const hold = (ms: number) => ({ status: 'HELD' as const, heldUntil: new Date(Date.now() + ms) });
    await db.eventSeat.createMany({
      data: [
        { row: 'A', number: 3, tier: 'PREMIUM' as const, priceCents: 6000, ...hold(3_600_000) },
        { row: 'A', number: 4, tier: 'PREMIUM' as const, priceCents: 6000, ...hold(-60_000) },
        { row: 'A', number: 5, tier: 'PREMIUM' as const, priceCents: 5555 },
        { row: 'B', number: 1, tier: 'STANDARD' as const, priceCents: 2500 },
        { row: 'B', number: 2, tier: 'STANDARD' as const, priceCents: 6000 },
      ].map((s) => ({ ...s, label: `${s.row}${s.number}`, eventId: demo.id })),
    });
    await event('midnight-frequencies-a1b2', new Date(Date.now() + 5 * DAY));
    const buyer = await db.user.create({ data: { email: 'real@buyer.test', name: 'Real Buyer', passwordHash: 'x' } });
    const order = await db.order.create({
      data: {
        userId: buyer.id, eventId: demo.id, status: 'PAID', paidAt: new Date(), expiresAt: new Date(), seatLabels: ['A1'], subtotalCents: 6000, feeCents: 150, totalCents: 6150,
        payments: { create: { idempotencyKey: 'real-payment', status: 'SUCCEEDED', amountCents: 6150 } },
      },
    });
    await db.eventSeat.update({ where: { id: demo.seats[0].id }, data: { status: 'BOOKED', orderId: order.id } });
    await db.ticket.create({ data: { code: 'REAL-TICK-ET', orderId: order.id, eventId: demo.id, seatId: demo.seats[0].id, userId: buyer.id } });
    before = await realData();
  });

  afterAll(async () => {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  });

  it('adds the missing events once and leaves real data alone', async () => {
    const old = await db.event.findUniqueOrThrow({ where: { slug: 'midnight-frequencies' } });
    seed();
    const events = await demoEvents();
    expect(events.map((e) => e.slug)).toEqual([
      'build-systems-summit', 'city-derby-night', 'jazz-after-dark', 'midnight-frequencies', 'stand-up-saturdays', 'the-glass-orchard',
    ]);
    expect(new Set(events.map((e) => e.category)).size).toBe(5);
    expect(new Set(events.map((e) => e.startsAt.toISOString().slice(0, 10))).size).toBe(6);
    for (const e of events) expect(e.startsAt.getTime()).toBeGreaterThan(Date.now() + 182 * DAY);

    expect(weekday(events.find((e) => e.slug === 'stand-up-saturdays')!.startsAt)).toBe('Saturday');

    // 8 PM UTC became 8 PM at the venue, on the same date.
    const midnight = events.find((e) => e.slug === 'midnight-frequencies')!;
    expect(eventDate(midnight.startsAt, 'Asia/Kolkata')).toBe(eventDate(old.startsAt, 'UTC').replace('UTC', 'IST'));

    const counts = async () => Promise.all([db.venue.count(), db.event.count(), db.eventSeat.count(), db.order.count(), db.payment.count(), db.ticket.count(), db.user.count(), db.activity.count()]);
    const rows = async () => JSON.stringify([await db.eventSeat.findMany({ orderBy: { id: 'asc' } }), await db.order.findMany({ orderBy: { id: 'asc' } })]);
    const first = await counts();
    const firstRows = await rows();
    expect(first[0]).toBe(3);
    expect(seed()).not.toContain('rupee');
    expect(await counts()).toEqual(first);
    expect(await rows()).toBe(firstRows);
    expect(await demoEvents()).toEqual(events);
    expect(await realData()).toBe(before);
  });

  it('moves only seats that can still be bought to rupee prices', async () => {
    const event = await db.event.findUniqueOrThrow({ where: { slug: 'midnight-frequencies' }, include: { seats: true } });
    expect(event).toMatchObject({ standardPriceCents: 79900, premiumPriceCents: 199900 });
    expect(Object.fromEntries(event.seats.map((s) => [s.label, s.priceCents]))).toEqual({
      A1: 6000, // sold
      A2: 199900, // available
      A3: 6000, // on hold right now
      A4: 199900, // hold expired, so it can be bought again
      A5: 5555, // not the old demo price
      B1: 79900,
      B2: 6000, // the old premium price, on a standard seat
    });

    // Once the live hold is released, the next deploy catches that seat up.
    await db.eventSeat.updateMany({ where: { eventId: event.id, label: 'A3' }, data: { status: 'AVAILABLE', heldUntil: null } });
    expect(seed()).toContain('Moved 0 demo event(s) and 1 unsold seat(s)');
    expect(await db.eventSeat.findFirst({ where: { eventId: event.id, label: 'A3' } })).toMatchObject({ priceCents: 199900 });
    expect(await realData()).toBe(before);
  });

  it('keeps every paid order adding up: seats + fee = total = payment', async () => {
    const orders = await db.order.findMany({ where: { status: 'PAID' }, include: { seats: true, payments: true } });
    expect(orders.length).toBeGreaterThan(50);
    for (const o of orders) {
      expect(o.seats.reduce((sum, s) => sum + s.priceCents, 0)).toBe(o.subtotalCents);
      expect(o.subtotalCents + o.feeCents).toBe(o.totalCents);
      expect(o.payments.map((p) => p.amountCents)).toEqual([o.totalCents]);
    }
    expect(orders.find((o) => o.totalCents === 6150)).toBeDefined(); // the order from before the change
    expect(orders.filter((o) => o.feeCents === 3000 * o.seats.length)).toHaveLength(orders.length - 1);
  });

  it('sells whole orders: every booked seat has one ticket and one paid order', async () => {
    const [booked, tickets] = await Promise.all([
      db.eventSeat.findMany({ where: { status: 'BOOKED' }, include: { order: true, ticket: true } }), db.ticket.count(),
    ]);
    expect(booked.length).toBe(tickets);
    for (const s of booked) {
      expect(s.ticket?.orderId).toBe(s.orderId);
      expect(s.order?.seatLabels).toContain(s.label);
    }
  });

  it('moves nothing when it runs again 60 days later', async () => {
    const events = await demoEvents();
    expect(seed(60)).not.toContain('Moved');
    expect(await demoEvents()).toEqual(events);
    expect(await realData()).toBe(before);
  });

  it('moves every event on sale once one is under 30 days away, and keeps Saturdays', async () => {
    const events = await demoEvents();
    const first = Math.min(...events.map((e) => e.startsAt.getTime()));
    const later = Math.ceil((first - Date.now()) / DAY) - 20;
    expect(seed(later)).toContain('Moved 6 demo event(s)');
    const moved = await demoEvents();
    for (const e of moved) expect(e.startsAt.getTime()).toBeGreaterThan(Date.now() + (later + 200) * DAY);
    expect(weekday(moved.find((e) => e.slug === 'stand-up-saturdays')!.startsAt)).toBe('Saturday');
    expect(await realData()).toBe(before);
    for (const e of events) await db.event.update({ where: { id: e.id }, data: { startsAt: e.startsAt } });
  });

  it('keeps dates ahead without putting a cancelled or draft event back on sale', async () => {
    const soon = new Date(Date.now() + 10 * DAY);
    await db.event.update({ where: { slug: 'city-derby-night' }, data: { status: 'CANCELLED', startsAt: soon } });
    await db.event.update({ where: { slug: 'jazz-after-dark' }, data: { status: 'DRAFT', startsAt: soon } });
    await db.event.update({ where: { slug: 'stand-up-saturdays' }, data: { startsAt: soon } });
    seed();
    const events = new Map((await demoEvents()).map((e) => [e.slug, e]));
    expect(events.size).toBe(6);
    expect(events.get('city-derby-night')).toMatchObject({ status: 'CANCELLED', startsAt: soon });
    expect(events.get('jazz-after-dark')).toMatchObject({ status: 'DRAFT', startsAt: soon });
    const onSale = [...events.values()].filter((e) => e.status === 'ON_SALE');
    expect(onSale).toHaveLength(4);
    for (const e of onSale) expect(e.startsAt.getTime()).toBeGreaterThan(Date.now() + 182 * DAY);
    expect(await realData()).toBe(before);
  });
});

it('puts Stand-Up Saturdays on a Saturday in the local seed too', async () => {
  const name = `${schema}_local`;
  const local = new PrismaClient({ datasourceUrl: urlFor(name) });
  try {
    migrate({ DATABASE_URL: urlFor(name) });
    run(['node_modules/tsx/dist/cli.mjs', 'prisma/seed.ts'], { DATABASE_URL: urlFor(name) });
    const event = await local.event.findUniqueOrThrow({ where: { slug: 'stand-up-saturdays' } });
    expect(weekday(event.startsAt)).toBe('Saturday');
    expect(event.startsAt.getTime()).toBeGreaterThan(Date.now());
  } finally {
    await local.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
    await local.$disconnect();
  }
});
