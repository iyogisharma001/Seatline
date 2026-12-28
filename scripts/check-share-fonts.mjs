/**
 * Runs after every build. Vercel ships only the files each route's .nft.json lists, so a font
 * missing there works on a laptop and breaks link previews on the live site.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FONTS = readdirSync('src/lib/share-fonts').filter((f) => f.endsWith('.ttf')).map((f) => path.resolve('src/lib/share-fonts', f));
const ROUTES = ['opengraph-image', 'organiser/opengraph-image', 'events/[slug]/opengraph-image'];

const problems = FONTS.length === 2 ? [] : [`expected 2 fonts in src/lib/share-fonts, found ${FONTS.length}`];
for (const route of ROUTES) {
  const trace = path.resolve('.next/server/app', route, 'route.js.nft.json');
  if (!existsSync(trace)) {
    problems.push(`${route}: no trace file at ${trace}`);
    continue;
  }
  const shipped = new Set(JSON.parse(readFileSync(trace, 'utf8')).files.map((f) => path.resolve(path.dirname(trace), f)));
  for (const font of FONTS) if (!shipped.has(font)) problems.push(`${route}: ${path.basename(font)} is not shipped with it`);
}

if (problems.length) {
  console.error(`Link preview images would fail once deployed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Link preview fonts are shipped with all ${ROUTES.length} image routes.`);
