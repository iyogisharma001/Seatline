import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Tests run against a separate `<db>_test` database so they never touch dev data. */
export function testDatabaseUrl(): string {
  let base = process.env.DATABASE_URL;
  const envFile = path.resolve(__dirname, '../../.env');
  if (!base && existsSync(envFile)) {
    base = readFileSync(envFile, 'utf8').match(/^DATABASE_URL=(.+)$/m)?.[1]?.trim();
  }
  if (!base) throw new Error('DATABASE_URL is not set (copy .env.example to .env)');
  const url = new URL(base);
  if (!url.pathname.endsWith('_test')) url.pathname = `${url.pathname}_test`;
  return url.toString();
}
