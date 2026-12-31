import { deliver, dueMail } from '../modules/mail/delivery';
import {
  automaticRuns,
  processInvestigation,
  dueRuns,
} from '../modules/investigations/investigation.service';
import { dueKnowledge, processKnowledge } from '../modules/knowledge-base/processing';
import { storage } from '../modules/knowledge-base/storage';
import { Job, Queue, Worker, UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { env } from '../config/env';
import { connection, prefix, coordination } from '../infrastructure/redis/client';
import { prisma } from '../infrastructure/database/prisma';
import { evaluateDue, discoverDue, type DueCursor } from '../modules/alerts/evaluation.service';
import { claim, finish, live } from '../modules/health-checks/execution';
import { probe } from '../modules/health-checks/probe';
import { dispatchNotification } from '../modules/notifications/notifications.service';
import { retain } from './retention';

const schedule = z
  .object({
    id: z.string().uuid(),
    version: z.number().int().positive(),
    due: z.number().int().nonnegative().max(8640000000000000),
  })
  .strict();
const inbox = z.object({ id: z.string().uuid() }).strict();
const maintenance = z.object({ bucket: z.number().int().nonnegative() }).strict();
const queues = {
  mail: 2,
  investigations: env.AI_CONCURRENCY,
  knowledge: env.KNOWLEDGE_CONCURRENCY,
  alerts: env.ALERT_CONCURRENCY,
  checks: env.CHECK_CONCURRENCY,
  notifications: env.NOTIFICATION_CONCURRENCY,
  maintenance: 1,
};
export type Kind = keyof typeof queues;
export const kinds = Object.keys(queues) as Kind[];
const history = { age: env.JOB_HISTORY_HOURS * 3600, count: env.JOB_HISTORY_LIMIT };
const namespace = prefix + ':jobs';
export function producer(kind: Kind, redis: ReturnType<typeof connection>) {
  const q = new Queue(kind, {
    connection: redis,
    prefix: namespace,
    defaultJobOptions: {
      attempts: env.JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: env.JOB_BACKOFF_MS, jitter: 0.3 },
      removeOnComplete: kind === 'maintenance' ? history : true,
      removeOnFail: history,
    },
  });
  q.on('error', () => console.warn({ event: 'queue.error', kind }));
  return q;
}
function parse<T>(schema: z.ZodType<T>, job: Job) {
  const result = schema.safeParse(job.data);
  if (!result.success || job.name !== job.queueName)
    throw new UnrecoverableError('Invalid payload');
  return result.data;
}
export async function processJob(kind: Kind, job: Job, execute = probe) {
  const now = new Date();
  if (kind === 'mail') return deliver(parse(inbox, job).id);
  if (kind === 'investigations') return processInvestigation(parse(inbox, job).id);
  if (kind === 'knowledge') return processKnowledge(parse(inbox, job).id);
  if (kind === 'notifications') return dispatchNotification(parse(inbox, job).id);
  if (kind === 'maintenance') {
    parse(maintenance, job);
    if (env.KNOWLEDGE_SECRET) await storage.sweep();
    if (env.RETENTION_ENABLED === 'true') await retain(now, env.RETENTION_DRY_RUN === 'true');
    await coordination((r) => r.set(prefix + ':maintenance', now.toISOString()));
    return;
  }
  const target = parse(schedule, job);
  if (kind === 'alerts') {
    await evaluateDue(
      { id: target.id, version: target.version, nextEvaluationAt: new Date(target.due) },
      now,
    );
    return;
  }
  const lease = await claim(now, undefined, target);
  if (!lease) return;
  const started = new Date();
  const check = lease.check;
  const observation =
    check.intervalSeconds < env.CHECK_MIN_INTERVAL_SECONDS ||
    check.timeoutMs > env.CHECK_MAX_TIMEOUT_MS
      ? { status: null, latencyMs: null, failure: 'POLICY' as const }
      : await execute(check);
  await finish(lease, observation, started);
}
export function consumer(
  kind: Kind,
  redis: ReturnType<typeof connection>,
  handler = processJob,
  timing?: { lockDuration: number; stalledInterval: number },
) {
  const worker = new Worker(
    kind,
    async (job) => {
      try {
        await handler(kind, job);
      } catch (error) {
        if (error instanceof UnrecoverableError) throw error;
        // BullMQ persists exception messages. Never persist driver or customer errors.
        throw Error('Job execution failed');
      }
    },
    {
      prefix: namespace,
      connection: redis,
      concurrency: queues[kind],
      maxStalledCount: 2,
      ...timing,
    },
  );
  worker.on('error', () => console.warn({ event: 'worker.error', kind }));
  worker.on('stalled', () => console.warn({ event: 'worker.stalled', kind }));
  function log(job: Job, event: string) {
    const start = job.processedOn ?? Date.now();
    console.info({
      event,
      kind,
      attempts: job.attemptsMade,
      retries: Math.max(0, job.attemptsMade - 1),
      delayMs: start - (typeof job.data?.due === 'number' ? job.data.due : job.timestamp),
      durationMs: Date.now() - start,
    });
  }
  worker.on('completed', (job) => log(job, 'job.completed'));
  worker.on('failed', (job) => {
    if (job) log(job, 'job.failed');
  });
  return worker;
}
type Payload = z.infer<typeof schedule> | z.infer<typeof inbox> | z.infer<typeof maintenance>;
export async function enqueue(queue: Queue, items: Payload[]) {
  if (!items.length) return;
  const jobs = items.map((data) => ({
    name: queue.name,
    data,
    opts: {
      jobId:
        'bucket' in data
          ? 'tick-' + data.bucket
          : 'due' in data
            ? [data.id, data.version, data.due].join('-')
            : data.id,
    },
  }));
  // Failed jobs retain their IDs. Allow a fresh bounded attempt cycle after cooldown.
  if (await queue.getFailedCount()) {
    await Promise.all(
      jobs.map(async (j) => {
        const previous = await queue.getJob(j.opts.jobId);
        if (
          previous?.failedReason &&
          previous.finishedOn &&
          previous.finishedOn < Date.now() - 60000 &&
          (await previous.isFailed())
        )
          await previous.retry('failed', { resetAttemptsMade: true });
      }),
    );
  }
  await queue.addBulk(jobs);
}
export function dispatcher(queue: Queue) {
  let cursor: DueCursor | undefined;
  let bucket = -1;
  return async (now = new Date()) => {
    const cutoff: Date = cursor?.cutoff ?? now;
    const kind = queue.name;
    if (kind === 'mail') {
      await enqueue(queue, await dueMail(now));
      return;
    }
    if (kind === 'investigations') {
      await enqueue(queue, await dueRuns(now));
      const tick = Math.floor(+now / 30000);
      if (bucket !== tick && env.AI_INVESTIGATION_ENABLED === 'true') {
        bucket = tick;
        await automaticRuns(now);
      }
      return;
    }
    if (kind === 'knowledge') {
      if (env.KNOWLEDGE_SECRET) await enqueue(queue, await dueKnowledge(now));
      return;
    }
    if (kind === 'maintenance') {
      const current = Math.floor(+now / (env.MAINTENANCE_INTERVAL_SECONDS * 1000));
      if (bucket !== current) {
        await enqueue(queue, [{ bucket: current }]);
        bucket = current;
      }
      return;
    }
    const size = kind === 'checks' ? env.CHECK_BATCH_SIZE : env.ALERT_BATCH_SIZE;
    const rows =
      kind === 'alerts'
        ? (await discoverDue(now, size, cursor)).map((r) => ({ ...r, date: r.nextEvaluationAt! }))
        : kind === 'checks'
          ? (
              await prisma.healthCheck.findMany({
                where: {
                  ...live,
                  nextCheckAt: { lte: cutoff },
                  OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
                  AND: cursor
                    ? [
                        {
                          OR: [
                            { nextCheckAt: { gt: cursor.due } },
                            { nextCheckAt: cursor.due, id: { gt: cursor.id } },
                          ],
                        },
                      ]
                    : [],
                },
                select: { id: true, version: true, nextCheckAt: true },
                take: size,
                orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
              })
            ).map((r) => ({ ...r, date: r.nextCheckAt! }))
          : (
              await prisma.notification.findMany({
                where: {
                  dispatchPending: true,
                  createdAt: { lte: cutoff },
                  OR: cursor
                    ? [
                        { createdAt: { gt: cursor.due } },
                        { createdAt: cursor.due, id: { gt: cursor.id } },
                      ]
                    : undefined,
                },
                select: { id: true, createdAt: true },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take: size,
              })
            ).map((r) => ({ ...r, date: r.createdAt }));
    await enqueue(
      queue,
      rows.map((r) =>
        'version' in r ? { id: r.id, version: r.version, due: +r.date } : { id: r.id },
      ),
    );
    const last = rows.at(-1);
    cursor = last && rows.length === size ? { id: last.id, due: last.date, cutoff } : undefined;
  };
}
