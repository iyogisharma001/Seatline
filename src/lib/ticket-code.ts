import { randomInt } from 'node:crypto';

// No 0/O or 1/I so codes can be read aloud and typed at the door.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 10 random characters (~50 bits) formatted as XXXX-XXXX-XX. */
export function ticketCode(): string {
  const chars = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8).join('')}`;
}
