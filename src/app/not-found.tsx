import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md pt-24 text-center">
      <p className="font-display text-7xl font-extrabold text-accent">404</p>
      <h1 className="mt-4 font-display text-2xl font-bold">This seat doesn’t exist</h1>
      <p className="mt-2 text-muted">The page you’re looking for isn’t here.</p>
      <Link href="/" className="btn-primary mt-6">Browse events</Link>
    </div>
  );
}
