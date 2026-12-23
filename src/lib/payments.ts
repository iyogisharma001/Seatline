import { randomBytes } from 'node:crypto';
import { config } from './config';

export type ChargeResult = { ok: true; providerRef: string } | { ok: false; reason: string; providerRef?: undefined };

/**
 * Demo payment gateway. It never moves money: it waits briefly, then approves or
 * declines. Swap this function for a real provider adapter (Stripe, Razorpay, ...)
 * that returns the same ChargeResult; the booking saga does not change.
 */
export async function charge(input: { amountCents: number; reference: string; forceDecline?: boolean }): Promise<ChargeResult> {
  await new Promise((resolve) => setTimeout(resolve, process.env.NODE_ENV === 'test' ? 5 : 350));
  if (input.amountCents <= 0) return { ok: false, reason: 'Invalid amount' };
  if (input.forceDecline) return { ok: false, reason: 'Card declined (simulated by buyer)' };
  if (Math.random() < config.mockFailureRate) return { ok: false, reason: 'Card declined by issuer (random demo failure)' };
  return { ok: true, providerRef: `mock_${randomBytes(8).toString('hex')}` };
}
