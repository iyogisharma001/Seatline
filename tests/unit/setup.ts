import { testDatabaseUrl } from './test-db';

process.env.DATABASE_URL = testDatabaseUrl();
process.env.MOCK_PAYMENT_FAILURE_RATE = '0';
process.env.HOLD_MINUTES = '5';
process.env.BOOKING_FEE_CENTS = '3000';
// REDIS_URL is left as configured: tests pass with or without Redis.
