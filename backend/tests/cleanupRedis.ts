import { connection, prefix } from '../src/infrastructure/redis/client';

export async function cleanupRedis() {
  if (process.env.NODE_ENV !== 'test' || !/^(vitest|e2e)_[a-f0-9-]{36}:test$/.test(prefix))
    throw Error('Unexpected test prefix');
  const client = connection();
  try {
    await client.connect();
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', prefix + ':*', 'COUNT', 100);
      if (keys.length) await client.unlink(...keys);
      cursor = next;
    } while (cursor !== '0');
  } finally {
    client.disconnect();
  }
}
