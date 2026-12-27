import { env } from '../config/env';
import { discoverDue, evaluateDue, type DueCursor } from '../modules/alerts/evaluation.service';

export class AlertScheduler {
  private cursor?: DueCursor;
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  constructor(
    private readonly discover = discoverDue,
    private readonly evaluate = evaluateDue,
  ) {}
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), env.ALERT_POLL_MS);
    this.timer.unref();
    void this.tick();
  }
  async stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }
  tick(now = new Date()) {
    if (!this.running) {
      this.running = this.processBatch(now)
        .catch(() => console.error({ event: 'alert.discovery_failed' }))
        .finally(() => {
          this.running = undefined;
        });
    }
    return this.running;
  }
  private async processBatch(now: Date) {
    const claims = await this.discover(now, env.ALERT_BATCH_SIZE, this.cursor);
    const last = claims.at(-1);
    this.cursor =
      claims.length === env.ALERT_BATCH_SIZE && last?.nextEvaluationAt
        ? { id: last.id, due: last.nextEvaluationAt, cutoff: this.cursor?.cutoff ?? now }
        : undefined;
    if (!claims.length) return;
    const started = Date.now();
    const count = claims.length;
    let evaluated = 0,
      failed = 0;
    const worker = async () => {
      for (let claim = claims.shift(); claim; claim = claims.shift()) {
        try {
          if (await this.evaluate(claim, now)) evaluated++;
        } catch {
          failed++;
          console.error({
            event: 'alert.evaluation_failed',
            ruleId: claim.id,
            version: claim.version,
          });
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(claims.length, env.ALERT_CONCURRENCY) }, worker),
    );
    console.info({
      event: 'alert.batch',
      count,
      evaluated,
      failed,
      durationMs: Date.now() - started,
    });
  }
}
