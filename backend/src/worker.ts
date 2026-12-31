import { writeFile } from 'node:fs/promises';
import { env } from './config/env';
import { randomUUID } from 'node:crypto';
import { connection, coordination, closeRedis, prefix } from './infrastructure/redis/client';
import { prisma } from './infrastructure/database/prisma';
import { consumer, dispatcher, kinds, processJob, producer } from './jobs/distributed';
import { probe } from './modules/health-checks/probe';

function periodic(ms: number, task: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  const run = () => {
    pending ??= task()
      .catch(() => console.warn({ event: 'worker.dispatch_failed' }))
      .finally(() => {
        pending = undefined;
      });
  };
  const timer = setInterval(run, ms);
  run();
  return () => {
    clearInterval(timer);
    return pending;
  };
}
export async function startWorker(execute = probe) {
  const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (env.NODE_ENV === 'test' && db.name !== 'pulseops_test') throw Error('Expected pulseops_test');
  const redis = connection(true);
  const active = kinds.filter((k) =>
    k === 'knowledge'
      ? !!env.KNOWLEDGE_SECRET
      : k === 'checks'
        ? env.CHECK_SCHEDULER_ENABLED
        : k === 'alerts'
          ? env.ALERT_SCHEDULER_ENABLED
          : true,
  );
  const queues = active.map((k) => producer(k, redis));
  const workers = active.map((k) =>
    consumer(k, redis, (kind, job) => processJob(kind, job, execute)),
  );
  const stops = queues.map((q) =>
    periodic(
      q.name === 'checks' ? env.CHECK_POLL_MS : q.name === 'alerts' ? env.ALERT_POLL_MS : 1000,
      dispatcher(q),
    ),
  );
  const key = prefix + ':worker:' + randomUUID();
  stops.push(
    periodic(5000, async () => {
      await prisma.$queryRaw`SELECT 1`;
      if (redis.status === 'ready' && workers.every((w) => w.isRunning())) {
        await coordination((r) => r.set(key, Date.now(), 'EX', 15));
        if (env.NODE_ENV === 'production')
          await writeFile('/tmp/worker-ready', String(Date.now()), { mode: 0o600 });
      }
    }),
  );
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), env.WORKER_SHUTDOWN_MS).unref();
    const stopped = stops.map((stop) => stop());
    await Promise.all([...stopped, ...workers.map((w) => w.close())]);
    await Promise.all(queues.map((q) => q.close()));
    await coordination((r) => r.del(key)).catch(() => {});
    redis.disconnect();
    closeRedis();
    await prisma.$disconnect();

    console.info({ event: 'worker.stopped' });
  }
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => void close().catch(() => process.exit(1)));
  return close;
}
if (require.main === module)
  void startWorker().catch(() => {
    console.error({ event: 'worker.start_failed' });
    process.exit(1);
  });
