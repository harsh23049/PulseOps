import { afterAll } from 'vitest';
import { cleanupRedis } from './cleanupRedis';
import { closeRedis } from '../src/infrastructure/redis/client';
afterAll(async () => {
  closeRedis();
  await cleanupRedis();
});
