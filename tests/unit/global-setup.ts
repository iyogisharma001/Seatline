import { execSync } from 'node:child_process';
import { testDatabaseUrl } from './test-db';

/**
 * Applies migrations to the `<db>_test` database (creating it if needed).
 * Non-destructive: every test builds its own event and users, so no reset is required.
 */
export default function setup() {
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testDatabaseUrl(), PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
}
