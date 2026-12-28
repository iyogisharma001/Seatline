import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  // The build cannot tell that the link preview images read these fonts, and Vercel ships only the files it lists.
  outputFileTracingIncludes: { '**/opengraph-image': ['./src/lib/share-fonts/*.ttf'] },
  poweredByHeader: false,
  // Always put the title and preview tags in <head>. By default Next.js streams them later for apps it does not know.
  htmlLimitedBots: /.*/,
  serverExternalPackages: ['ioredis'],
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ],
  }],
};

export default nextConfig;
