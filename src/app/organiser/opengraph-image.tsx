import { BarsStub, SHARE_SIZE, shareImage } from '@/components/ShareImage';

export const alt = 'Seatline organiser view: a view-only sales dashboard';
export const size = SHARE_SIZE;
export const contentType = 'image/png';

export default function Image() {
  return shareImage({
    lead: 'teal', kicker: 'View-only demo', title: 'Organiser view', stub: <BarsStub />,
    footer: 'Revenue, seats sold and live holds for six demo events',
  });
}
