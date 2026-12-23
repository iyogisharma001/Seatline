import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Header } from '@/components/Header';
import './globals.css';

// Bundled rather than fetched from Google Fonts, so builds work offline and cannot fail on a font download.
const inter = localFont({ src: './fonts/inter.woff2', weight: '100 900', variable: '--font-inter' });
const display = localFont({ src: './fonts/bricolage-grotesque.woff2', weight: '200 800', variable: '--font-display' });

export const metadata: Metadata = {
  title: { default: 'Seatline · Live event tickets', template: '%s · Seatline' },
  description: 'Pick your exact seat, hold it while you check out, and get QR tickets instantly.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        <Header />
        <main className="mx-auto w-full max-w-6xl px-5 pb-24">{children}</main>
        <footer className="border-t border-line py-8 text-center text-xs text-muted">
          Seatline demo · payments are simulated and no money moves
        </footer>
      </body>
    </html>
  );
}
