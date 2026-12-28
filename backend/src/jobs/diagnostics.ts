import { connection, prefix } from '../infrastructure/redis/client';
import { kinds, producer } from './distributed';
import { prisma } from '../infrastructure/database/prisma';
async function main() {
  const client = connection();
  try {
    await client.connect();
    await prisma.$queryRaw`SELECT 1`;
    let cursor = '0';
    const heartbeats = new Set<string>();
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', prefix + ':worker:*', 'COUNT', 200);
      for (const key of keys) heartbeats.add(key);
      cursor = next;
    } while (cursor !== '0');
    console.info({
      redis: 'connected',
      database: 'connected',
      workers: heartbeats.size,
      lastMaintenance: await client.get(prefix + ':maintenance'),
    });
    if (!heartbeats.size) process.exitCode = 1;
    for (const kind of kinds) {
      const queue = producer(kind, client);
      try {
        const counts = await queue.getJobCounts(
          'waiting',
          'active',
          'delayed',
          'failed',
          'completed',
        );
        console.info({ kind, ...counts, depth: counts.waiting + counts.active + counts.delayed });
      } finally {
        await queue.close();
      }
    }
  } finally {
    client.disconnect();
    await prisma.$disconnect();
  }
}
void main().catch(() => {
  console.error({ event: 'diagnostics.unavailable' });
  process.exitCode = 1;
});
