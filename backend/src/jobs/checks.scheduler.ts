import { env } from '../config/env';
import { claim, finish } from '../modules/health-checks/execution';
import { probe, type Observation } from '../modules/health-checks/probe';
import type { HealthCheck } from '@prisma/client';

export class CheckScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;
  constructor(
    private readonly execute: (check: HealthCheck) => Promise<Observation> = probe,
    private readonly clock = () => new Date(),
  ) {}
  start() {
    if (this.timer) return;
    this.stopping = false;
    this.timer = setInterval(() => void this.tick(), env.CHECK_POLL_MS);
    this.timer.unref();
    void this.tick();
  }
  async stop() {
    this.stopping = true;
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }
  tick() {
    if (!this.running)
      this.running = this.batch()
        .catch(() => console.error({ event: 'health.discovery_failed' }))
        .finally(() => {
          this.running = undefined;
        });
    return this.running;
  }
  private async batch() {
    const cutoff = this.clock();
    let remaining = env.CHECK_BATCH_SIZE;
    const worker = async () => {
      while (!this.stopping && remaining-- > 0) {
        try {
          const job = await claim(cutoff, this.clock);
          if (!job) return;
          const executedAt = this.clock();
          const exceedsLimits =
            job.check.intervalSeconds < env.CHECK_MIN_INTERVAL_SECONDS ||
            job.check.timeoutMs > env.CHECK_MAX_TIMEOUT_MS;
          const observation: Observation = exceedsLimits
            ? { status: null, latencyMs: null, failure: 'POLICY' }
            : await this.execute(job.check);
          const saved = await finish(job, observation, executedAt, this.clock());
          console.info({
            event: saved ? 'health.completed' : 'health.stale',
            id: job.check.id,
            failure: observation.failure,
          });
        } catch {
          console.error({ event: 'health.execution_failed' });
        }
      }
    };
    await Promise.all(Array.from({ length: env.CHECK_CONCURRENCY }, worker));
  }
}
