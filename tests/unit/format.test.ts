import { describe, expect, it } from 'vitest';
import { dateParts, eventDate } from '@/lib/format';

const NEXT_YEAR = new Date(2027, 11, 24, 20, 0);

describe('event dates', () => {
  it('always show the year, so a far-off event does not look expired', () => {
    expect(eventDate(NEXT_YEAR)).toBe('Fri, Dec 24, 2027, 8:00 PM');
    expect(dateParts(NEXT_YEAR)).toMatchObject({ day: '24', monthShort: 'Dec', year: '2027', weekdayShort: 'Fri' });
  });
});
