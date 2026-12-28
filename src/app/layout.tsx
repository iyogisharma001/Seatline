import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Header } from '@/components/Header';
import './globals.css';

// Bundled rather than fetched from Google Fonts, so builds work offline and cannot fail on a font download.
const archivo = localFont({ src: './fonts/archivo.woff2', weight: '100 900', variable: '--font-archivo' });
const archivoNarrow = localFont({ src: './fonts/archivo-narrow.woff2', weight: '400 700', variable: '--font-archivo-narrow' });
const anybody = localFont({
  src: './fonts/anybody.woff2', weight: '100 900', variable: '--font-anybody',
  declarations: [{ prop: 'font-stretch', value: '50% 150%' }],
});

export const metadata: Metadata = {
  title: { default: 'Seatline · Live event tickets', template: '%s · Seatline' },
  description: 'Pick your exact seat, hold it while you check out, and get QR tickets instantly.',
  // Each page's own title and description are copied into its link preview. The images are the opengraph-image files.
  openGraph: { type: 'website', siteName: 'Seatline', locale: 'en_IN' },
  twitter: { card: 'summary_large_image' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${archivoNarrow.variable} ${anybody.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <Header />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 md:px-12">{children}</main>
        <footer className="on-ink bg-ink px-4 py-6 text-center text-sm text-canvas">
          Seatline is a demo. Payments are simulated and no money moves.
        </footer>
      </body>
    </html>
  );
}
