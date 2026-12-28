function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return value;
}

export const config = {
  get holdMinutes() { return num('HOLD_MINUTES', 8); },
  /** Per ticket, in paise. */
  get bookingFeeCents() { return num('BOOKING_FEE_CENTS', 3000); },
  get mockFailureRate() { return Math.min(1, Math.max(0, num('MOCK_PAYMENT_FAILURE_RATE', 0))); },
  get redisUrl() { return process.env.REDIS_URL || ''; },
  sessionDays: 30,
  sessionCookie: 'tb_session',
};
