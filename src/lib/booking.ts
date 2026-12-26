import { randomUUID } from 'node:crypto';
import { Prisma, type EventStatus, type Order, type Payment, type SeatStatus } from '@prisma/client';
import { prisma } from './db';
import { config } from './config';
import { AppError, badRequest, conflict, notFound } from './errors';
import { acquireSeatLocks, releaseSeatLocks } from './locks';
import { charge, type ChargeResult } from './payments';
import { ticketCode } from './ticket-code';

type Tx = Prisma.TransactionClient;
const TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

function naturalLabelSort(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

async function log(tx: Tx | typeof prisma, type: string, message: string, extra: { eventId?: string; userId?: string } = {}) {
  await tx.activity.create({ data: { type, message, ...extra } });
}

/* ------------------------------------------------------------------ seat map */

export type SeatView = {
  id: string;
  label: string;
  row: string;
  number: number;
  tier: 'STANDARD' | 'PREMIUM';
  priceCents: number;
  status: SeatStatus | 'MINE';
};

/** Seat states as a buyer should see them: expired holds read as available. */
export async function getSeatMap(eventId: string, viewerId?: string): Promise<SeatView[]> {
  const now = new Date();
  const seats = await prisma.eventSeat.findMany({
    where: { eventId },
    select: {
      id: true, label: true, row: true, number: true, tier: true, priceCents: true, status: true, heldUntil: true,
      order: { select: { userId: true, status: true } },
    },
    orderBy: [{ row: 'asc' }, { number: 'asc' }],
  });
  return seats
    .map((s) => {
      let status: SeatView['status'] = s.status;
      if (s.status === 'HELD') {
        if (!s.heldUntil || s.heldUntil <= now) status = 'AVAILABLE';
        else if (viewerId && s.order?.userId === viewerId && s.order.status === 'PENDING') status = 'MINE';
      }
      return { id: s.id, label: s.label, row: s.row, number: s.number, tier: s.tier, priceCents: s.priceCents, status };
    })
    .sort((a, b) => (a.row.length - b.row.length) || a.row.localeCompare(b.row) || a.number - b.number);
}

/* --------------------------------------------------------------------- holds */

type LockedSeat = { id: string; label: string; status: SeatStatus; heldUntil: Date | null; priceCents: number; orderId: string | null };

/**
 * Holds 1..maxPerOrder seats for one buyer as a PENDING order.
 *
 * 1. Redis (optional): one Lua script locks every seat key or none. Contended
 *    requests are rejected here instead of queueing on row locks.
 * 2. PostgreSQL (authoritative): the seat rows are locked FOR UPDATE in a stable
 *    order, checked, and flipped to HELD with a conditional update. If any seat
 *    was taken the whole transaction rolls back, and any earlier hold survives.
 */
export async function createHold(userId: string, eventId: string, rawSeatIds: string[]) {
  const seatIds = [...new Set(rawSeatIds)].sort();
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw notFound('Event');
  if (event.status !== 'ON_SALE') throw conflict('NOT_ON_SALE', 'Tickets for this event are not on sale.');
  if (event.startsAt <= new Date()) throw conflict('EVENT_STARTED', 'This event has already started.');
  if (seatIds.length === 0) throw badRequest('Select at least one seat.', 'NO_SEATS');
  if (seatIds.length > event.maxPerOrder) {
    throw badRequest(`You can hold at most ${event.maxPerOrder} seats per order.`, 'TOO_MANY_SEATS');
  }

  await expireStaleOrders(eventId);

  // New seats replace the buyer's current unpaid hold, so its own locks must not count as contention.
  const current = await prisma.order.findMany({ where: { userId, eventId, status: 'PENDING' }, select: { id: true } });

  const orderId = randomUUID();
  const ttlMs = config.holdMinutes * 60_000;
  const expiresAt = new Date(Date.now() + ttlMs);

  const lock = await acquireSeatLocks(eventId, seatIds, orderId, ttlMs, current.map((o) => o.id));
  if (lock === 'contended') {
    throw conflict('SEATS_UNAVAILABLE', 'Someone else is checking out one of those seats. Pick different seats.');
  }

  try {
    const { order, replaced } = await prisma.$transaction(async (tx) => {
      // One hold at a time per buyer, so parallel requests cannot collect more than maxPerOrder seats.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
      const previous = await tx.$queryRaw<{ id: string; seatLabels: string[] }[]>`
        SELECT id, "seatLabels" FROM "Order"
        WHERE "userId" = ${userId} AND "eventId" = ${eventId} AND status = 'PENDING'
        ORDER BY id
        FOR UPDATE`;
      const previousIds = previous.map((o) => o.id);

      // Lock old and new seats together in id order, so buyers swapping seats cannot deadlock.
      const locked = await tx.$queryRaw<LockedSeat[]>`
        SELECT id, label, status, "heldUntil", "priceCents", "orderId"
        FROM "EventSeat"
        WHERE "eventId" = ${eventId} AND (id = ANY(${seatIds}) OR "orderId" = ANY(${previousIds}))
        ORDER BY id
        FOR UPDATE`;
      const rows = locked.filter((r) => seatIds.includes(r.id));
      if (rows.length !== seatIds.length) throw badRequest('One or more seats do not exist for this event.', 'SEAT_NOT_FOUND');

      const now = new Date();
      const taken = rows.filter((r) => r.status === 'BOOKED'
        || (r.status === 'HELD' && r.heldUntil && r.heldUntil > now && !previousIds.includes(r.orderId ?? '')));
      if (taken.length) {
        const labels = taken.map((r) => r.label).sort(naturalLabelSort).join(', ');
        throw conflict('SEATS_UNAVAILABLE', `Already taken: ${labels}. Pick different seats.`);
      }

      const replaced: { orderId: string; seatIds: string[] }[] = [];
      for (const old of previous) {
        replaced.push({ orderId: old.id, seatIds: await closeHold(tx, old.id) });
        await log(tx, 'hold.cancelled', `Released ${old.seatLabels.join(', ')}`, { eventId, userId });
      }

      const subtotalCents = rows.reduce((sum, r) => sum + r.priceCents, 0);
      const feeCents = config.bookingFeeCents * rows.length;
      const created = await tx.order.create({
        data: {
          id: orderId, userId, eventId, expiresAt,
          seatLabels: rows.map((r) => r.label).sort(naturalLabelSort),
          subtotalCents, feeCents, totalCents: subtotalCents + feeCents,
        },
      });

      const updated = await tx.eventSeat.updateMany({
        where: {
          id: { in: seatIds }, eventId,
          OR: [{ status: 'AVAILABLE' }, { status: 'HELD', heldUntil: { lte: now } }],
        },
        data: { status: 'HELD', orderId, heldUntil: expiresAt, version: { increment: 1 } },
      });
      if (updated.count !== seatIds.length) throw conflict('SEATS_UNAVAILABLE', 'A seat was just taken. Pick different seats.');

      await log(tx, 'hold.created', `Held ${created.seatLabels.join(', ')}`, { eventId, userId });
      return { order: created, replaced };
    }, TX_OPTIONS);
    for (const old of replaced) await releaseSeatLocks(eventId, old.seatIds, old.orderId);
    return { ...order, locking: lock === 'acquired' ? 'redis+postgres' : 'postgres' };
  } catch (error) {
    if (lock === 'acquired') await releaseSeatLocks(eventId, seatIds, orderId);
    throw error;
  }
}

async function releaseOrderSeats(tx: Tx, orderId: string): Promise<string[]> {
  const seats = await tx.eventSeat.findMany({ where: { orderId, status: 'HELD' }, select: { id: true } });
  if (seats.length) {
    await tx.eventSeat.updateMany({
      where: { orderId, status: 'HELD' },
      data: { status: 'AVAILABLE', orderId: null, heldUntil: null, version: { increment: 1 } },
    });
  }
  return seats.map((s) => s.id);
}

/** Cancels an order whose row is already locked. Returns the seats it released. */
async function closeHold(tx: Tx, orderId: string): Promise<string[]> {
  await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } });
  return releaseOrderSeats(tx, orderId);
}

async function lockOrder(tx: Tx, orderId: string) {
  const rows = await tx.$queryRaw<Pick<Order, 'id' | 'status' | 'expiresAt' | 'userId' | 'eventId' | 'seatLabels' | 'totalCents'>[]>`
    SELECT id, status, "expiresAt", "userId", "eventId", "seatLabels", "totalCents" FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  return rows[0] ?? null;
}

/**
 * Reads the event's status and keeps it from changing until this transaction ends.
 * Lock order is always order, then event, then seats. FOR SHARE lets payments for
 * one event run side by side, and does not block the foreign-key check createHold
 * makes after locking seats. Only a status change has to wait.
 */
async function lockEventStatus(tx: Tx, eventId: string): Promise<EventStatus> {
  const [event] = await tx.$queryRaw<{ status: EventStatus }[]>`SELECT status FROM "Event" WHERE id = ${eventId} FOR SHARE`;
  return event.status;
}

/**
 * Publishes, unpublishes or cancels an event. It waits for payments that are being
 * recorded at that moment; any that finish later see the new status.
 */
export async function setEventStatus(eventId: string, status: EventStatus) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.update({ where: { id: eventId }, data: { status } });
    await log(tx, 'event.status', `"${event.title}" is now ${status.replace('_', ' ').toLowerCase()}`, { eventId });
    return event;
  }, TX_OPTIONS);
}

/** Buyer gives up a hold: seats go straight back on sale. */
export async function cancelOrder(userId: string, orderId: string): Promise<void> {
  const { eventId, seatIds } = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order || order.userId !== userId) throw notFound('Order');
    if (order.status !== 'PENDING') throw conflict('ORDER_CLOSED', 'Only an unpaid hold can be cancelled.');
    const released = await closeHold(tx, orderId);
    await log(tx, 'hold.cancelled', `Released ${order.seatLabels.join(', ')}`, { eventId: order.eventId, userId });
    return { eventId: order.eventId, seatIds: released };
  }, TX_OPTIONS);
  await releaseSeatLocks(eventId, seatIds, orderId);
}

/** Marks overdue PENDING orders EXPIRED and frees seats they still hold. */
export async function expireStaleOrders(eventId?: string): Promise<number> {
  const now = new Date();
  const stale = await prisma.order.findMany({
    where: { status: 'PENDING', expiresAt: { lte: now }, ...(eventId ? { eventId } : {}) },
    select: { id: true },
  });
  if (!stale.length) return 0;
  const ids = stale.map((o) => o.id);
  const [expired] = await prisma.$transaction([
    prisma.order.updateMany({ where: { id: { in: ids }, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } }),
    prisma.eventSeat.updateMany({
      where: { orderId: { in: ids }, status: 'HELD', heldUntil: { lte: now } },
      data: { status: 'AVAILABLE', orderId: null, heldUntil: null, version: { increment: 1 } },
    }),
  ]);
  if (expired.count) await log(prisma, 'hold.expired', `${expired.count} hold(s) expired`, { eventId });
  return expired.count;
}

/* ------------------------------------------------------------------ payments */

export type PayResult = { order: Order; payment: Payment; replayed: boolean };

/**
 * Charges a held order. Safe to retry: the Idempotency-Key is unique, so a
 * repeated request returns the original payment instead of charging twice.
 */
export async function payOrder(
  userId: string,
  orderId: string,
  idempotencyKey: string,
  opts: { forceDecline?: boolean } = {},
): Promise<PayResult> {
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 200) {
    throw badRequest('An Idempotency-Key header of 8-200 characters is required.', 'IDEMPOTENCY_KEY_REQUIRED');
  }

  const replay = async (): Promise<PayResult | null> => {
    const prior = await prisma.payment.findUnique({ where: { idempotencyKey }, include: { order: true } });
    if (!prior) return null;
    if (prior.orderId !== orderId || prior.order.userId !== userId) {
      throw conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request.');
    }
    const { order, ...payment } = prior;
    return { order, payment, replayed: true };
  };

  const prior = await replay();
  if (prior) return prior;

  // The order row is locked while the attempt is recorded, so two attempts can never both reach the gateway.
  let payment: Payment | null;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      if (!order || order.userId !== userId) throw notFound('Order');
      // The same key arriving concurrently is a retry of that payment: replay it rather than refuse.
      if (await tx.payment.findUnique({ where: { idempotencyKey }, select: { id: true } })) return null;
      if (order.status === 'PAID') throw conflict('ALREADY_PAID', 'This order is already paid.');
      if (order.status !== 'PENDING') throw conflict('ORDER_CLOSED', 'This hold was cancelled or has expired.');
      if (order.expiresAt <= new Date()) {
        throw conflict('HOLD_EXPIRED', 'Your hold expired before payment. Please pick your seats again.');
      }
      const eventStatus = await lockEventStatus(tx, order.eventId);
      if (eventStatus !== 'ON_SALE') {
        throw conflict('NOT_ON_SALE', eventStatus === 'CANCELLED'
          ? 'This event has been cancelled. Nothing was charged.'
          : 'Tickets for this event are not on sale right now. Nothing was charged.');
      }
      const inFlight = await tx.payment.findFirst({ where: { orderId, status: 'PROCESSING' }, select: { id: true } });
      if (inFlight) throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this order is already processing.');
      return tx.payment.create({
        data: { orderId, idempotencyKey, status: 'PROCESSING', amountCents: order.totalCents },
      });
    }, TX_OPTIONS);
  } catch (error) {
    if (error instanceof AppError && error.code === 'HOLD_EXPIRED') await expireStaleOrders();
    // Two orders racing with one key: the unique index lets only the first through.
    const raced = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' ? await replay() : null;
    if (raced) return raced;
    throw error;
  }
  if (!payment) return (await replay())!;

  let result: ChargeResult;
  try {
    result = await charge({ amountCents: payment.amountCents, reference: payment.id, forceDecline: opts.forceDecline });
  } catch (error) {
    result = { ok: false, reason: `Payment gateway error: ${(error as Error).message}` };
  }
  return finalizePayment(payment.id, result);
}

/**
 * Applies a gateway result exactly once. A success that arrives after the hold
 * expired or the event was cancelled (or for an already-paid order) is recorded as REFUNDED, never booked.
 */
export async function finalizePayment(paymentId: string, result: ChargeResult): Promise<PayResult> {
  const releasedLocks: { eventId: string; seatIds: string[]; orderId: string }[] = [];

  const out = await prisma.$transaction(async (tx) => {
    const { orderId } = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { orderId: true } });
    const order = await lockOrder(tx, orderId);
    if (!order) throw notFound('Order');
    // Read the payment only once the order is locked: a duplicate notification may have just settled it.
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const finish = async (): Promise<PayResult> => ({
      order: await tx.order.findUniqueOrThrow({ where: { id: order.id } }),
      payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }),
      replayed: false,
    });

    if (payment.status !== 'PROCESSING') return { ...(await finish()), replayed: true };

    if (!result.ok) {
      await tx.payment.update({ where: { id: paymentId }, data: { status: 'FAILED', failureReason: result.reason } });
      await log(tx, 'payment.failed', `Payment declined: ${result.reason}`, { eventId: order.eventId, userId: order.userId });
      return finish();
    }

    const now = new Date();
    const refund = async (reason: string, closeAs: 'EXPIRED' | 'CANCELLED' = 'EXPIRED') => {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'REFUNDED', providerRef: result.providerRef, failureReason: reason },
      });
      if (order.status === 'PENDING') {
        await tx.order.update({ where: { id: order.id }, data: { status: closeAs } });
        const seatIds = await releaseOrderSeats(tx, order.id);
        releasedLocks.push({ eventId: order.eventId, seatIds, orderId: order.id });
      }
      await log(tx, 'payment.refunded', `Refund issued: ${reason}`, { eventId: order.eventId, userId: order.userId });
      return finish();
    };

    if (order.status === 'PAID') return refund('Duplicate payment for an order that was already paid');
    if ((await lockEventStatus(tx, order.eventId)) === 'CANCELLED') {
      return refund('The event was cancelled before the payment completed', 'CANCELLED');
    }
    if (order.status !== 'PENDING' || order.expiresAt <= now) return refund('Hold expired before the payment completed');

    const seats = await tx.eventSeat.findMany({ where: { orderId: order.id, status: 'HELD' }, select: { id: true } });
    if (seats.length !== order.seatLabels.length) return refund('Seat reservation was lost before payment completed');

    const seatIds = seats.map((s) => s.id);
    await tx.eventSeat.updateMany({
      where: { id: { in: seatIds }, orderId: order.id, status: 'HELD' },
      data: { status: 'BOOKED', heldUntil: null, version: { increment: 1 } },
    });
    await tx.ticket.createMany({
      data: seatIds.map((seatId) => ({ code: ticketCode(), orderId: order.id, eventId: order.eventId, seatId, userId: order.userId })),
    });
    await tx.order.update({ where: { id: order.id }, data: { status: 'PAID', paidAt: now } });
    await tx.payment.update({ where: { id: paymentId }, data: { status: 'SUCCEEDED', providerRef: result.providerRef } });
    await log(tx, 'order.paid', `Booked ${order.seatLabels.join(', ')}`, { eventId: order.eventId, userId: order.userId });
    releasedLocks.push({ eventId: order.eventId, seatIds, orderId: order.id });
    return finish();
  }, TX_OPTIONS);

  for (const l of releasedLocks) await releaseSeatLocks(l.eventId, l.seatIds, l.orderId);
  return out;
}

/* ------------------------------------------------------------------ check-in */

export type CheckInResult =
  | { result: 'OK' | 'ALREADY_CHECKED_IN'; code: string; seat: string; holder: string; event: string; checkedInAt: Date; timeZone: string }
  | { result: 'INVALID' | 'WRONG_EVENT' | 'EVENT_CANCELLED'; code: string; event?: string };

export async function checkInTicket(rawCode: string, eventId?: string): Promise<CheckInResult> {
  const code = rawCode.trim().toUpperCase();
  const find = () => prisma.ticket.findUnique({
    where: { code },
    include: { event: { select: { id: true, title: true, status: true, venue: { select: { timezone: true } } } }, seat: { select: { label: true } }, user: { select: { name: true } } },
  });
  const ticket = await find();
  if (!ticket) return { result: 'INVALID', code };
  if (eventId && ticket.eventId !== eventId) return { result: 'WRONG_EVENT', code, event: ticket.event.title };
  if (ticket.event.status === 'CANCELLED') return { result: 'EVENT_CANCELLED', code, event: ticket.event.title };

  const now = new Date();
  // Conditional update: two scanners racing on one ticket admit it only once.
  const claimed = await prisma.ticket.updateMany({ where: { id: ticket.id, checkedInAt: null }, data: { checkedInAt: now } });
  const base = { code, seat: ticket.seat.label, holder: ticket.user.name, event: ticket.event.title, timeZone: ticket.event.venue.timezone };
  if (claimed.count === 0) {
    const current = await find();
    return { result: 'ALREADY_CHECKED_IN', ...base, checkedInAt: current?.checkedInAt ?? now };
  }
  await log(prisma, 'ticket.checked_in', `Checked in ${ticket.seat.label} (${ticket.user.name})`, { eventId: ticket.eventId, userId: ticket.userId });
  return { result: 'OK', ...base, checkedInAt: now };
}
