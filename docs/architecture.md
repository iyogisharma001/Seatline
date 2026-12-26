# Architecture

## Invariants

1. A seat is `BOOKED` by at most one paid order.
2. A hold is all-or-nothing: a buyer never ends up holding part of the seats they asked for.
3. One payment intent (Idempotency-Key) charges at most once, and a charge only books seats if the hold was still alive when it was applied.
4. A ticket is admitted at the door at most once.

Each invariant is enforced by PostgreSQL (row locks, conditional updates, unique constraints) and covered by a test in `tests/unit/booking.test.ts`.

## Components

```mermaid
flowchart LR
  Browser -->|pages + JSON API| Next[Next.js app]
  Next -->|seat-lock Lua, rate limits| Redis[(Redis, optional)]
  Next -->|transactions| PG[(PostgreSQL)]
  Next -->|charge| Gateway[Payment gateway adapter]
```

A single stateless Next.js service serves the React pages (server components read the database directly) and the REST API (`src/app/api`). Any number of replicas can run behind a load balancer. Sessions live in PostgreSQL, and rate limits and seat locks in Redis.

## Data model

```mermaid
erDiagram
  Venue ||--o{ Event : hosts
  Event ||--o{ EventSeat : has
  Event ||--o{ Order : sells
  User ||--o{ Order : places
  Order ||--o{ EventSeat : holds
  Order ||--o{ Payment : "paid by"
  Order ||--o{ Ticket : issues
  EventSeat ||--o| Ticket : "admits via"
  User ||--o{ Session : has
```

`EventSeat` is materialised per event when it is created, so seat state for one event never contends with another. Each row carries `status`, `orderId`, `heldUntil` and a `version` counter.

Each `Venue` has an IANA `timezone` (default `Asia/Kolkata`). `Event.startsAt` is stored as an exact instant and always shown on the venue's clock, whatever zone the server or the browser runs in. The admin form sends the time as typed, with no zone, and the server reads it on the venue's clock. The API also accepts a timestamp with an offset.

## State machines

**Seat:** `AVAILABLE → HELD → BOOKED`; `HELD → AVAILABLE` on cancel or expiry. A `HELD` seat whose `heldUntil` has passed is treated as `AVAILABLE` by every reader and writer.

**Order:** `PENDING → PAID`, or `PENDING → CANCELLED | EXPIRED`.

**Payment:** `PROCESSING → SUCCEEDED | FAILED | REFUNDED`.

| Situation | Result |
|---|---|
| Gateway approves, hold alive | Seats `BOOKED`, tickets issued, order `PAID` |
| Gateway declines | Payment `FAILED`; the hold stays so the buyer can retry until it expires |
| Gateway approves after hold expired | Payment `REFUNDED`; order `EXPIRED`; seats released |
| Event not on sale when the buyer presses Pay | Refused with `NOT_ON_SALE`; no payment is recorded |
| Event cancelled while the payment is processing | Payment `REFUNDED`; order `CANCELLED`; seats released; no tickets |
| The same gateway result delivered again | No change; the first result stands |
| Two attempts to pay one order at once | One charge; the other gets `PAYMENT_IN_PROGRESS` or `ALREADY_PAID` |
| Same Idempotency-Key sent again | Original payment returned (`Idempotent-Replayed: true`) |

## Hold protocol

1. Validate the event is on sale and the seat count is within `maxPerOrder`.
2. Sweep this event's stale holds.
3. **Redis (optional):** a Lua script checks every `seat-lock:{event}:{seat}` key, then sets all of them with the order id as owner and a TTL equal to the hold. Locks from the buyer's own earlier hold can be taken over. All keys share a `{event}` hash tag, so the script stays valid on Redis Cluster.
4. **PostgreSQL:** one transaction does the rest. It locks the buyer's row (one hold per event, even when their requests race), their earlier hold, and then all old and new seats with `SELECT … FOR UPDATE ORDER BY id`. It rejects anything booked or held by someone else, cancels the earlier hold, inserts the order, and flips the seats to `HELD` with a conditional `updateMany` whose row count must equal the request size.
5. If step 4 fails, the buyer keeps their earlier hold, and only the Redis keys this order owns are released.

Redis cuts contention: in a hot on-sale moment, most losers are rejected by one Lua script instead of queueing on row locks. `npm run bench` measures the difference. PostgreSQL remains the single source of truth, which is why the engine degrades to Postgres-only when Redis is unavailable.

## Payments and cancellation

Recording a payment attempt and applying its result each lock the order, then the event, then the seats. The event row is locked `FOR SHARE`, so payments for one event do not wait for each other, and holds are not blocked either: inserting an order only needs a `KEY SHARE` lock on the event. A status change updates the event row, so it waits for payments being recorded at that moment, and every later one sees the new status. Once a cancellation returns, no ticket can be issued and no charge can start for that event.

Tickets paid for before the cancellation stay in place. Refunding them is not automated.

## Scaling notes

- **Hot events:** add a virtual waiting room (Redis sorted set plus signed admission tokens) before the seat map, and replace polling with SSE.
- **Database:** keep transactions short (they are: one statement per step). Partition `EventSeat` by event if seat counts grow into the millions, and watch lock-wait metrics before sharding.
- **Expiry:** lazy expiry needs no scheduler. A periodic `expireStaleOrders()` job can be added for tidier dashboards.
- **Payments:** a real adapter needs signed webhooks, a reconciliation job for `PROCESSING` payments, and a refund executor for `REFUNDED` rows.
