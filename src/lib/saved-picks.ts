/**
 * Seats picked but not yet held, kept per event for this browser tab so they
 * survive the trip through sign-in. Browsers can block or fill up session
 * storage, so a copy in memory covers moving between pages without a reload.
 */
const memory = new Map<string, string[]>();
const key = (eventId: string) => `seatline:picks:${eventId}`;

export function savePicks(eventId: string, seatIds: string[]): void {
  memory.set(eventId, seatIds);
  try { sessionStorage.setItem(key(eventId), JSON.stringify(seatIds)); } catch { /* the copy in memory remains */ }
}

export function loadPicks(eventId: string): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key(eventId)) ?? 'null');
    if (Array.isArray(saved)) return saved.filter((id): id is string => typeof id === 'string');
  } catch { /* blocked, or not something we wrote */ }
  return memory.get(eventId) ?? [];
}

export function clearPicks(eventId: string): void {
  memory.delete(eventId);
  try { sessionStorage.removeItem(key(eventId)); } catch { /* nothing was stored */ }
}
