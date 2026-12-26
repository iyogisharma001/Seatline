import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventDate } from '@/lib/format';
import { testDatabaseUrl } from './test-db';

// The seed looks at every event, so it gets a schema of its own inside the test database.
const schema = `seed_${randomUUID().slice(0, 8)}`;
const url = new URL(testDatabaseUrl());
url.searchParams.set('schema', schema);
const db = new PrismaClient({ datasourceUrl: url.toString() });
const DAY = 86_400_000;

// ADMIN_* are blank so the run does not depend on the developer's .env. TZ matches Vercel.
const env = { ...process.env, DATABASE_URL: url.toString(), TZ: 'UTC', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' };
const run = (...args: string[]) => execFileSync(process.execPath, args, { env, encoding: 'utf8' });
const seed = () => run('node_modules/tsx/dist/cli.mjs', 'prisma/seed.ts', '--demo');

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
    run('node_modules/prisma/build/index.js', 'migrate', 'deploy');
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

    // 8 PM UTC became 8 PM at the venue, on the same date.
    const midnight = events.find((e) => e.slug === 'midnight-frequencies')!;
    expect(eventDate(midnight.startsAt, 'Asia/Kolkata')).toBe(eventDate(old.startsAt, 'UTC').replace('UTC', 'IST'));

    const counts = async () => Promise.all([db.venue.count(), db.event.count(), db.eventSeat.count(), db.order.count(), db.payment.count(), db.ticket.count(), db.user.count(), db.activity.count()]);
    const first = await counts();
    expect(first[0]).toBe(3);
    seed();
    expect(await counts()).toEqual(first);
    expect(await demoEvents()).toEqual(events);
    expect(await realData()).toBe(before);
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

  it('keeps dates ahead without putting a cancelled or draft event back on sale', async () => {
    const soon = new Date(Date.now() + 30 * DAY);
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
