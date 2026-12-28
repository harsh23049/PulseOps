import path from 'node:path';
import dotenv from 'dotenv';
import { assertSafeTestDatabaseUrl } from './dbGuard';

process.env.NODE_ENV = 'test';

const testEnvPath = path.resolve(process.cwd(), '.env.test');
dotenv.config({ path: testEnvPath, override: true });

assertSafeTestDatabaseUrl(process.env.DATABASE_URL);

// One isolated prefix per Vitest suite, including rate limits and Pub/Sub.
process.env.QUEUE_NAMESPACE = 'vitest_' + crypto.randomUUID();
