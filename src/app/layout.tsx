import type { Metadata } from 'next';
import { Inter, Bricolage_Grotesque } from 'next/font/google';
import { Header } from '@/components/Header';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', weight: ['600', '700', '800'] });

export const metadata: Metadata = {
  title: { default: 'Stagepass · Live event tickets', template: '%s · Stagepass' },
  description: 'Pick your exact seat, hold it while you check out, and get QR tickets instantly.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        <Header />
        <main className="mx-auto w-full max-w-6xl px-5 pb-24">{children}</main>
        <footer className="border-t border-line py-8 text-center text-xs text-muted">
          Stagepass demo · payments are simulated and no money moves
        </footer>
      </body>
    </html>
  );
}
