import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connection } from '../src/infrastructure/redis/client';
import { producer, consumer, enqueue } from '../src/jobs/distributed';
import { once } from 'node:events';

it('rejects invalid payloads permanently without retrying or logging values', async () => {
  const redis = connection(true);
  const queue = producer('notifications', redis);
  const worker = consumer('notifications', redis);
  try {
    const job = await queue.add('notifications', { id: randomUUID(), unknown: true });
    await vi.waitFor(async () => expect(await job.isFailed()).toBe(true), { timeout: 5000 });
    const saved = await queue.getJob(job.id!);
    expect(saved?.attemptsMade).toBe(1);
    expect(saved?.failedReason).toBe('Invalid payload');
  } finally {
    await worker.close();
    await queue.close();
    redis.disconnect();
  }
});

it('recovers a stalled BullMQ lock after forced worker interruption and drains on close', async () => {
  const redis = connection(true);
  const queue = producer('maintenance', redis);
  const timing = { lockDuration: 400, stalledInterval: 500 };
  let release!: () => void;
  const lost = consumer(
    'maintenance',
    redis,
    async () =>
      new Promise<void>((r) => {
        release = r;
      }),
    timing,
  );
  const started = once(lost, 'active');
  const id = 'tick-42';
  await enqueue(queue, [{ bucket: 42 }]);
  await started;
  await lost.close(true);
  const handler = vi.fn(async () => {});
  const survivor = consumer('maintenance', redis, handler, timing);
  try {
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1), { timeout: 6500 });
    await survivor.close();
    expect(await (await queue.getJob(id))?.isCompleted()).toBe(true);
  } finally {
    release();
    await survivor.close();
    await queue.close();
    redis.disconnect();
  }
});
