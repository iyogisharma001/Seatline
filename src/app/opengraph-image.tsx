import { SeatStub, SHARE_SIZE, shareImage } from '@/components/ShareImage';

export const alt = 'Seatline: pick the seat, hold it, you’re in';
export const size = SHARE_SIZE;
export const contentType = 'image/png';

export default function Image() {
  return shareImage({
    kicker: 'Live event tickets', title: 'Pick the seat.\nHold it.\nYou’re in.', stub: <SeatStub />,
    footer: 'Live seat maps, guaranteed holds and instant QR tickets',
  });
}
