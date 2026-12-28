import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { cancelOrder, checkInTicket, createHold, expireStaleOrders, finalizePayment, getSeatMap, payOrder, setEventStatus } from '@/lib/booking';
import { createEvent } from '@/lib/catalog';
import { AppError } from '@/lib/errors';

function configuredRedisUrl(): string | undefined {
  if (process.env.REDIS_URL) return process.env.REDIS_URL;
  const envFile = path.resolve(__dirname, '../../.env');
  return existsSync(envFile) ? readFileSync(envFile, 'utf8').match(/^REDIS_URL=(.+)$/m)?.[1]?.trim() : undefined;
}

const redisUrl = configuredRedisUrl();
const modes = [
  { name: 'PostgreSQL only', redisUrl: '' },
  ...(redisUrl ? [{ name: 'Redis + PostgreSQL', redisUrl }] : []),
];

async function expectAppError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

let n = 0;
async function makeUser(name = 'Buyer') {
  n += 1;
  return prisma.user.create({ data: { email: `u${n}-${Date.now()}@test.local`, name: `${name} ${n}`, passwordHash: 'x' } });
}

async function makeEvent(rows = 3) {
  const venue = await prisma.venue.create({ data: { name: 'Test Hall', city: 'Testville', address: '1 Test St', rows, seatsPerRow: 4 } });
  return createEvent({
    title: `Test Show ${++n} ${Date.now()}`, subtitle: '', description: 'A show for the test suite.', category: 'CONCERT', venueId: venue.id,
    startsAt: new Date(Date.now() + 7 * 86_400_000), standardPriceCents: 2000, premiumPriceCents: 5000,
    premiumRows: 1, maxPerOrder: 4, hue: 200, status: 'ON_SALE',
  });
}

const seatIds = async (eventId: string, labels: string[]) => {
  const seats = await prisma.eventSeat.findMany({ where: { eventId, label: { in: labels } } });
  return labels.map((l) => seats.find((s) => s.label === l)!.id);
};

describe.each(modes)('booking engine ($name)', ({ redisUrl: url }) => {
  beforeAll(async () => {
    process.env.REDIS_URL = url;
    const g = globalThis as { redis?: { disconnect(): void } | null };
    g.redis?.disconnect();
    g.redis = undefined; // force getRedis() to re-read REDIS_URL
  });

  let event: Awaited<ReturnType<typeof makeEvent>>;
  beforeEach(async () => { event = await makeEvent(); });

  it('holds seats, prices them, and reports the locking path', async () => {
    const user = await makeUser();
    const ids = await seatIds(event.id, ['A1', 'B2']);
    const order = await createHold(user.id, event.id, ids);
    expect(order.status).toBe('PENDING');
    expect(order.seatLabels).toEqual(['A1', 'B2']);
    expect(order.subtotalCents).toBe(5000 + 2000);
    expect(order.feeCents).toBe(6000);
    expect(order.locking).toBe(url ? 'redis+postgres' : 'postgres');
    const map = await getSeatMap(event.id, user.id);
    expect(map.filter((s) => s.status === 'MINE').map((s) => s.label)).toEqual(['A1', 'B2']);
    const otherView = await getSeatMap(event.id);
    expect(otherView.filter((s) => s.status === 'HELD')).toHaveLength(2);
  });

  it('lets exactly one of 25 concurrent buyers hold the same seats', async () => {
    const users = await Promise.all(Array.from({ length: 25 }, () => makeUser()));
    const ids = await seatIds(event.id, ['C1', 'C2']);
    const results = await Promise.allSettled(users.map((u) => createHold(u.id, event.id, ids)));
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost.every((r) => r.reason instanceof AppError && r.reason.code === 'SEATS_UNAVAILABLE')).toBe(true);
    const seats = await prisma.eventSeat.findMany({ where: { id: { in: ids } } });
    expect(new Set(seats.map((s) => s.orderId)).size).toBe(1);
    expect(await prisma.order.count({ where: { eventId: event.id } })).toBe(1);
  });

  it('never partially holds overlapping seat sets', async () => {
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    const [s1, s2, s3] = await seatIds(event.id, ['B1', 'B2', 'B3']);
    const results = await Promise.allSettled([createHold(a.id, event.id, [s1, s2]), createHold(b.id, event.id, [s2, s3])]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const held = await prisma.eventSeat.count({ where: { eventId: event.id, status: 'HELD' } });
    expect(held).toBe(2);
  });

  it('enforces the per-order seat limit and rejects unknown seats', async () => {
    const user = await makeUser();
    const five = await seatIds(event.id, ['A1', 'A2', 'A3', 'A4', 'B1']);
    await expectAppError(createHold(user.id, event.id, five), 'TOO_MANY_SEATS');
    await expectAppError(createHold(user.id, event.id, ['not-a-seat']), 'SEAT_NOT_FOUND');
  });

  it('replaces the buyer’s previous hold when they pick again', async () => {
    const user = await makeUser();
    const first = await createHold(user.id, event.id, await seatIds(event.id, ['A1']));
    const second = await createHold(user.id, event.id, await seatIds(event.id, ['A2']));
    expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('CANCELLED');
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'A1' } })).status).toBe('AVAILABLE');
    expect(second.status).toBe('PENDING');
  });

  it('keeps the current hold when the seats picked next are already taken', async () => {
    const [user, rival] = await Promise.all([makeUser(), makeUser()]);
    const mine = await createHold(user.id, event.id, await seatIds(event.id, ['A1']));
    await createHold(rival.id, event.id, await seatIds(event.id, ['A2']));
    await expectAppError(createHold(user.id, event.id, await seatIds(event.id, ['A1', 'A2'])), 'SEATS_UNAVAILABLE');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: mine.id } })).status).toBe('PENDING');
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'A1' } })).orderId).toBe(mine.id);
  });

  it('lets a buyer change a hold that overlaps the seats they already hold', async () => {
    const [user, rival] = await Promise.all([makeUser(), makeUser()]);
    const first = await createHold(user.id, event.id, await seatIds(event.id, ['A1', 'A3']));
    const second = await createHold(user.id, event.id, await seatIds(event.id, ['A1', 'A2']));
    expect(second.seatLabels).toEqual(['A1', 'A2']);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('CANCELLED');
    await expectAppError(createHold(rival.id, event.id, await seatIds(event.id, ['A1'])), 'SEATS_UNAVAILABLE');
    expect((await createHold(rival.id, event.id, await seatIds(event.id, ['A3']))).status).toBe('PENDING');
  });

  it('leaves a buyer with one hold per event when their own requests race', async () => {
    const user = await makeUser();
    const ids = await seatIds(event.id, ['A1', 'A2', 'A3', 'A4']);
    await Promise.allSettled(ids.map((id) => createHold(user.id, event.id, [id])));
    expect(await prisma.order.count({ where: { userId: user.id, eventId: event.id, status: 'PENDING' } })).toBe(1);
    expect(await prisma.eventSeat.count({ where: { eventId: event.id, status: 'HELD' } })).toBe(1);
  });

  it('books seats and issues one unique ticket per seat on payment', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['A3', 'A4']));
    const { order: paid, payment } = await payOrder(user.id, order.id, `key-${order.id}`);
    expect(payment.status).toBe('SUCCEEDED');
    expect(payment.amountCents).toBe(order.totalCents);
    expect(paid.status).toBe('PAID');
    const tickets = await prisma.ticket.findMany({ where: { orderId: order.id } });
    expect(tickets).toHaveLength(2);
    expect(tickets[0].code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{2}$/);
    expect(new Set(tickets.map((t) => t.code)).size).toBe(2);
    const seats = await prisma.eventSeat.findMany({ where: { orderId: order.id } });
    expect(seats.every((s) => s.status === 'BOOKED')).toBe(true);
    const other = await makeUser();
    await expectAppError(createHold(other.id, event.id, seats.map((s) => s.id)), 'SEATS_UNAVAILABLE');
  });

  it('treats a repeated Idempotency-Key as a replay, not a second charge', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['B4']));
    const key = `idem-${order.id}`;
    const [r1, r2] = await Promise.all([payOrder(user.id, order.id, key), payOrder(user.id, order.id, key)]);
    expect(r1.payment.id).toBe(r2.payment.id);
    expect([r1.replayed, r2.replayed].filter(Boolean)).toHaveLength(1);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.ticket.count({ where: { orderId: order.id } })).toBe(1);

    const again = await payOrder(user.id, order.id, key);
    expect(again.replayed).toBe(true);

    const other = await createHold(user.id, event.id, await seatIds(event.id, ['C4']));
    await expectAppError(payOrder(user.id, other.id, key), 'IDEMPOTENCY_KEY_REUSED');
  });

  it('keeps the hold after a decline so the buyer can retry', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['C3']));
    const declined = await payOrder(user.id, order.id, `decline-${order.id}`, { forceDecline: true });
    expect(declined.payment.status).toBe('FAILED');
    expect(declined.order.status).toBe('PENDING');
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'C3' } })).status).toBe('HELD');
    const retry = await payOrder(user.id, order.id, `retry-${order.id}`);
    expect(retry.payment.status).toBe('SUCCEEDED');
  });

  it('refuses to charge an expired hold and puts its seats back on sale', async () => {
    const user = await makeUser();
    const ids = await seatIds(event.id, ['A1']);
    const order = await createHold(user.id, event.id, ids);
    const past = new Date(Date.now() - 1000);
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: past } });
    await prisma.eventSeat.updateMany({ where: { orderId: order.id }, data: { heldUntil: past } });

    await expectAppError(payOrder(user.id, order.id, `late-${order.id}`), 'HOLD_EXPIRED');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('EXPIRED');

    const other = await makeUser();
    // Redis keys outlive a manually back-dated hold, so release them as a real expiry would.
    const { releaseSeatLocks } = await import('@/lib/locks');
    await releaseSeatLocks(event.id, ids, order.id);
    const next = await createHold(other.id, event.id, ids);
    expect(next.status).toBe('PENDING');
  });

  it('refunds a gateway success that lands after the hold expired', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['B1']));
    const payment = await prisma.payment.create({
      data: { orderId: order.id, idempotencyKey: `slow-${order.id}`, status: 'PROCESSING', amountCents: order.totalCents },
    });
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const result = await finalizePayment(payment.id, { ok: true, providerRef: 'mock_late' });
    expect(result.payment.status).toBe('REFUNDED');
    expect(result.order.status).toBe('EXPIRED');
    expect(await prisma.ticket.count({ where: { orderId: order.id } })).toBe(0);
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'B1' } })).status).toBe('AVAILABLE');

    const replay = await finalizePayment(payment.id, { ok: true, providerRef: 'mock_late' });
    expect(replay.payment.status).toBe('REFUNDED');
  });

  it('applies a gateway success once when the notification is delivered several times at once', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['B2']));
    const payment = await prisma.payment.create({
      data: { orderId: order.id, idempotencyKey: `dup-${order.id}`, status: 'PROCESSING', amountCents: order.totalCents },
    });
    const results = await Promise.all(Array.from({ length: 5 }, () => finalizePayment(payment.id, { ok: true, providerRef: 'mock_dup' })));
    expect(results.every((r) => r.payment.status === 'SUCCEEDED')).toBe(true);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('SUCCEEDED');
    expect(await prisma.ticket.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('starts only one charge when several payment attempts race', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['B3']));
    const results = await Promise.allSettled(['a', 'b', 'c'].map((k) => payOrder(user.id, order.id, `race-${k}-${order.id}`)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const payments = await prisma.payment.findMany({ where: { orderId: order.id } });
    expect(payments.map((p) => p.status)).toEqual(['SUCCEEDED']);
  });

  it('releases seats when a buyer cancels, and only their own order', async () => {
    const [user, stranger] = await Promise.all([makeUser(), makeUser()]);
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['A2']));
    await expectAppError(cancelOrder(stranger.id, order.id), 'NOT_FOUND');
    await cancelOrder(user.id, order.id);
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'A2' } })).status).toBe('AVAILABLE');
    await expectAppError(cancelOrder(user.id, order.id), 'ORDER_CLOSED');
  });

  it('sweeps stale holds', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['C1']));
    const past = new Date(Date.now() - 1000);
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: past } });
    await prisma.eventSeat.updateMany({ where: { orderId: order.id }, data: { heldUntil: past } });
    expect(await expireStaleOrders(event.id)).toBe(1);
    expect((await prisma.eventSeat.findFirstOrThrow({ where: { eventId: event.id, label: 'C1' } })).status).toBe('AVAILABLE');
  });

  it('admits each ticket exactly once, even with racing scanners', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['C2']));
    await payOrder(user.id, order.id, `door-${order.id}`);
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { orderId: order.id } });

    const scans = await Promise.all(Array.from({ length: 5 }, () => checkInTicket(ticket.code.toLowerCase(), event.id)));
    expect(scans.filter((s) => s.result === 'OK')).toHaveLength(1);
    expect(scans.filter((s) => s.result === 'ALREADY_CHECKED_IN')).toHaveLength(4);
    expect((await checkInTicket('ZZZZ-ZZZZ-ZZ')).result).toBe('INVALID');

    const elsewhere = await makeEvent();
    expect((await checkInTicket(ticket.code, elsewhere.id)).result).toBe('WRONG_EVENT');
  });

  it('stops sales for events that are not on sale', async () => {
    const user = await makeUser();
    await prisma.event.update({ where: { id: event.id }, data: { status: 'CANCELLED' } });
    await expectAppError(createHold(user.id, event.id, await seatIds(event.id, ['A1'])), 'NOT_ON_SALE');
  });

  it.each(['CANCELLED', 'DRAFT'] as const)('refuses to charge a hold once the event is %s', async (status) => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['A1']));
    await setEventStatus(event.id, status);
    await expectAppError(payOrder(user.id, order.id, `closed-${order.id}`), 'NOT_ON_SALE');
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('refunds a payment that was processing when the event was cancelled', async () => {
    const [user, other] = await Promise.all([makeUser(), makeUser()]);
    const ids = await seatIds(event.id, ['A1', 'A2']);
    const order = await createHold(user.id, event.id, ids);
    const payment = await prisma.payment.create({
      data: { orderId: order.id, idempotencyKey: `cancelled-${order.id}`, status: 'PROCESSING', amountCents: order.totalCents },
    });
    await setEventStatus(event.id, 'CANCELLED');

    const result = await finalizePayment(payment.id, { ok: true, providerRef: 'mock_cancelled' });
    expect(result.payment).toMatchObject({ status: 'REFUNDED', failureReason: 'The event was cancelled before the payment completed' });
    expect(result.order.status).toBe('CANCELLED');
    expect(await prisma.ticket.count({ where: { orderId: order.id } })).toBe(0);
    expect((await getSeatMap(event.id)).filter((s) => ids.includes(s.id)).map((s) => s.status)).toEqual(['AVAILABLE', 'AVAILABLE']);

    // The seats are free in Redis too: if the event goes back on sale, someone else can have them.
    await setEventStatus(event.id, 'ON_SALE');
    expect((await createHold(other.id, event.id, ids)).status).toBe('PENDING');
  });

  it('lets payments for one event run side by side', async () => {
    const user = await makeUser();
    const order = await createHold(user.id, event.id, await seatIds(event.id, ['B1']));
    await prisma.$transaction(async (tx) => {
      // Another payment is part-way through and holds its lock on the event.
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${event.id} FOR SHARE`;
      const paid = await Promise.race([
        payOrder(user.id, order.id, `side-by-side-${order.id}`).then((r) => r.payment.status),
        new Promise((resolve) => setTimeout(resolve, 3000, 'blocked')),
      ]);
      expect(paid).toBe('SUCCEEDED');
    }, { timeout: 10_000 });
  });

  it('stays consistent when payments, new holds and a cancellation land together', async () => {
    for (const delayMs of [0, 10, 25, 50]) {
      const show = await makeEvent(10);
      const seats = await prisma.eventSeat.findMany({ where: { eventId: show.id }, orderBy: { id: 'asc' } });
      const [payers, newcomers] = await Promise.all([15, 15].map((count) => Promise.all(Array.from({ length: count }, () => makeUser()))));
      const holds = await Promise.all(payers.map((u, i) => createHold(u.id, show.id, [seats[i].id])));

      const cancel = async () => {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        await setEventStatus(show.id, 'CANCELLED');
        return Promise.all([prisma.ticket.count({ where: { eventId: show.id } }), prisma.payment.count({ where: { order: { eventId: show.id } } })]);
      };
      const [atCancel, ...results] = await Promise.all([
        cancel(),
        ...payers.map((u, i) => payOrder(u.id, holds[i].id, `storm-${holds[i].id}`).catch((e: unknown) => e)),
        // Half of the new holds want free seats, half want seats that are being paid for.
        ...newcomers.map((u, i) => createHold(u.id, show.id, [seats[i % 2 ? i : 20 + i].id]).catch((e: unknown) => e)),
      ]);

      // Only expected refusals: a deadlock or timeout would surface here as a database error.
      const errors = results.filter((r) => r instanceof Error);
      expect(errors.filter((e) => !(e instanceof AppError && ['NOT_ON_SALE', 'SEATS_UNAVAILABLE'].includes(e.code)))).toEqual([]);

      // Nothing is booked, and no charge starts, after the cancellation has gone through.
      expect(await prisma.ticket.count({ where: { eventId: show.id } })).toBe(atCancel[0]);
      expect(await prisma.payment.count({ where: { order: { eventId: show.id } } })).toBe(atCancel[1]);

      const orders = await prisma.order.findMany({ where: { id: { in: holds.map((h) => h.id) } }, include: { payments: true, tickets: true, seats: true } });
      for (const o of orders) {
        const outcome = [o.status, o.payments.map((p) => p.status).join(), o.tickets.length, o.seats.map((s) => s.status).join()];
        expect([
          ['PAID', 'SUCCEEDED', 1, 'BOOKED'],
          ['CANCELLED', 'REFUNDED', 0, ''],
          ['PENDING', '', 0, 'HELD'], // payment refused; the hold runs out by itself
        ]).toContainEqual(outcome);
      }
    }
  });
});

afterAll(async () => {
  const g = globalThis as { redis?: { disconnect(): void } | null };
  g.redis?.disconnect();
  await prisma.$disconnect();
});
