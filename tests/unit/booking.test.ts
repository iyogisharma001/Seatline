import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { cancelOrder, checkInTicket, createHold, expireStaleOrders, finalizePayment, getSeatMap, payOrder } from '@/lib/booking';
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

async function makeEvent() {
  const venue = await prisma.venue.create({ data: { name: 'Test Hall', city: 'Testville', address: '1 Test St', rows: 3, seatsPerRow: 4 } });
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
    expect(order.feeCents).toBe(300);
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
});

afterAll(async () => {
  const g = globalThis as { redis?: { disconnect(): void } | null };
  g.redis?.disconnect();
  await prisma.$disconnect();
});
