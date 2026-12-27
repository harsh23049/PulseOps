import { setTimeout as sleep } from 'node:timers/promises';
import crypto from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { BoundedEventBuffer } from './buffer';
import {
  isRouteExcluded,
  normalizeEnvironment,
  normalizeMethod,
  normalizeRoute,
  sanitizeError,
} from './sanitize';
import { sendBatchWithRetry } from './transport';
import type { PulseOpsConfig, PulseOpsEnvironment, PulseOpsStats, TelemetryEvent } from './types';

const DEFAULT_ENDPOINT = 'http://localhost:4000';
const DEFAULT_BATCH_SIZE = 25;
const MAX_BATCH_SIZE = 100;
const DEFAULT_FLUSH_INTERVAL_MS = 5000;
const DEFAULT_MAX_BUFFER_SIZE = 1000;
const DEFAULT_REQUEST_TIMEOUT_MS = 5000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_REQUEST_LIFECYCLE_TIMEOUT_MS = 60_000;

const PULSEOPS_SKIP_KEY = Symbol('pulseops_skip');
const PULSEOPS_ERROR_KEY = Symbol('pulseops_error');

type AnnotatedRequest = Request & { [PULSEOPS_SKIP_KEY]?: boolean };
type AnnotatedResponse = Response & { [PULSEOPS_ERROR_KEY]?: unknown };

function resolveIngestUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/v1/telemetry/ingest')) {
    return trimmed;
  }
  return `${trimmed}/api/v1/telemetry/ingest`;
}

export class PulseOps {
  private readonly apiKey: string;
  private readonly ingestUrl: string;
  private readonly serviceName?: string;
  private readonly environment?: PulseOpsEnvironment;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly requestLifecycleTimeoutMs: number;
  private readonly excludeRoutes: Array<string | RegExp>;
  private readonly enabled: boolean;
  private readonly onError?: (err: unknown) => void;
  private readonly fetchImpl: typeof fetch;
  private readonly buffer: BoundedEventBuffer;

  private timer: ReturnType<typeof setInterval> | null = null;
  private flushingPromise: Promise<void> | null = null;
  private closed = false;
  private sentCount = 0;
  private readonly shutdown = new AbortController();
  private readonly shutdownTimeoutMs: number;
  private readonly maxRetryDelayMs: number;
  private closing?: Promise<void>;
  private retry?: TelemetryEvent[];
  private resumeAt = 0;
  private active = 0;
  private retried = 0;
  private aborted = 0;
  private timedOut = 0;
  private failedCount = 0;

  constructor(config: PulseOpsConfig) {
    this.shutdownTimeoutMs = Math.min(60000, Math.max(1, config.shutdownTimeoutMs || 5000));
    this.maxRetryDelayMs = Math.min(60000, Math.max(1, config.maxRetryDelayMs || 5000));
    this.apiKey = (config.apiKey || '').trim();
    this.ingestUrl = resolveIngestUrl(config.endpoint || DEFAULT_ENDPOINT);
    this.serviceName = config.serviceName?.trim().slice(0, 100) || undefined;
    this.environment = normalizeEnvironment(config.environment);
    this.batchSize = Math.max(
      1,
      Math.min(Math.floor(config.batchSize || DEFAULT_BATCH_SIZE), MAX_BATCH_SIZE),
    );
    this.flushIntervalMs = Math.max(100, config.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS);
    this.requestTimeoutMs = Math.max(
      100,
      Math.min(2147483647, Math.floor(config.requestTimeoutMs || DEFAULT_REQUEST_TIMEOUT_MS)),
    );
    const retries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.maxRetries = Number.isFinite(retries)
      ? Math.max(0, Math.min(Math.floor(retries), 5))
      : DEFAULT_MAX_RETRIES;
    this.requestLifecycleTimeoutMs = Math.max(
      100,
      config.requestLifecycleTimeoutMs ?? DEFAULT_REQUEST_LIFECYCLE_TIMEOUT_MS,
    );
    this.excludeRoutes = config.excludeRoutes ?? [];
    this.enabled = (config.enabled ?? true) && this.apiKey.length > 0;
    this.onError = config.onError;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.buffer = new BoundedEventBuffer(config.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE);

    if (this.enabled) {
      this.startTimer();
    }
  }

  static ignoreRequest(req: Request): void {
    (req as AnnotatedRequest)[PULSEOPS_SKIP_KEY] = true;
  }

  ignoreRequest(req: Request): void {
    PulseOps.ignoreRequest(req);
  }

  middleware(): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!this.enabled || this.closed) {
        next();
        return;
      }

      const startedAtNs = process.hrtime.bigint();
      const timestamp = new Date().toISOString();
      let finalized = false;
      let lifecycleTimer: ReturnType<typeof setTimeout> | null = null;

      const recordOnce = (timedOut: boolean) => {
        if (finalized) {
          return;
        }
        finalized = true;

        if (lifecycleTimer) {
          clearTimeout(lifecycleTimer);
          lifecycleTimer = null;
        }

        res.off('finish', onFinish);
        res.off('close', onClose);
        req.off('aborted', onAbort);

        if ((req as AnnotatedRequest)[PULSEOPS_SKIP_KEY] || res.locals?.pulseopsSkip === true) {
          return;
        }

        try {
          const route = normalizeRoute(req);
          if (
            isRouteExcluded(route, this.excludeRoutes) ||
            (this.excludeRoutes.length &&
              isRouteExcluded(req.originalUrl.split('?')[0], this.excludeRoutes))
          ) {
            return;
          }

          if (timedOut) {
            this.timedOut++;
            return;
          }
          if (req.aborted || !res.writableFinished) {
            this.aborted++;
            return;
          }
          const durationMs = Number(process.hrtime.bigint() - startedAtNs) / 1_000_000;
          const statusCode = res.statusCode;
          const errorMeta = sanitizeError(
            (res as AnnotatedResponse)[PULSEOPS_ERROR_KEY] ?? res.locals?.pulseopsError,
          );
          const event: TelemetryEvent = {
            eventId: crypto.randomUUID(),
            schemaVersion: 1,
            timestamp,
            method: normalizeMethod(req.method),
            route,
            statusCode,
            durationMs: Number(durationMs.toFixed(3)),
            ...(this.serviceName ? { service: this.serviceName } : {}),
            ...(this.environment ? { environment: this.environment } : {}),
            ...(errorMeta ? { error: errorMeta } : {}),
          };

          this.enqueue(event);
        } catch (err) {
          this.reportError(err);
        }
      };

      const onFinish = () => recordOnce(false);
      const onClose = () => recordOnce(false);

      const onAbort = () => recordOnce(false);
      req.on('aborted', onAbort);
      res.on('finish', onFinish);
      res.on('close', onClose);

      lifecycleTimer = setTimeout(() => recordOnce(true), this.requestLifecycleTimeoutMs);
      lifecycleTimer.unref?.();

      next();
    };
  }

  errorMiddleware(): ErrorRequestHandler {
    return (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      (res as AnnotatedResponse)[PULSEOPS_ERROR_KEY] = err;
      next(err);
    };
  }

  getStats(): PulseOpsStats {
    return {
      buffered: this.buffer.size() + (this.retry?.length ?? 0),
      retried: this.retried,
      aborted: this.aborted,
      timedOut: this.timedOut,
      dropped: this.buffer.getDroppedCount() + this.failedCount,
      sent: this.sentCount,
      failed: this.failedCount,
    };
  }

  flush(): Promise<void> {
    if (!this.flushingPromise) {
      this.flushingPromise = Promise.resolve()
        .then(() => this.drain())
        .catch((err) => {
          if (!this.shutdown.signal.aborted) this.reportError(err);
        })
        .finally(() => {
          this.flushingPromise = null;
        });
    }
    return this.flushingPromise;
  }

  private async drain() {
    const signal = this.shutdown.signal;
    while (!signal.aborted && (this.retry || this.buffer.size())) {
      const retry = this.retry;
      if (this.resumeAt > Date.now()) {
        await sleep(this.resumeAt - Date.now(), undefined, { signal });
      }
      if (signal.aborted) return;
      const events = retry ?? this.buffer.drain(this.batchSize);
      this.retry = undefined;
      if (retry) this.retried += events.length;
      this.active = events.length;
      const result = await sendBatchWithRetry({
        endpointUrl: this.ingestUrl,
        apiKey: this.apiKey,
        events,
        signal,
        requestTimeoutMs: this.requestTimeoutMs,
        maxRetries: this.maxRetries,
        maxRetryDelayMs: this.maxRetryDelayMs,
        fetchImpl: this.fetchImpl,
        onRetry: () => {
          this.retried += events.length;
        },
      });
      if (signal.aborted) return;
      this.active = 0;
      if (result.ok) {
        this.sentCount += events.length;
        continue;
      }
      this.reportError(result.error);
      this.resumeAt = Date.now() + result.delay;
      // One reserved batch outside the queue, replayed once on the next flush.
      if (!retry && !this.closed && result.retryable) {
        this.retry = events;
        return;
      }
      this.failedCount += events.length;
    }
  }

  close(): Promise<void> {
    if (!this.closing) this.closing = this.finish();
    return this.closing;
  }

  private async finish() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timeout = setTimeout(() => {
        this.shutdown.abort();
        resolve();
      }, this.shutdownTimeoutMs);
    });
    do {
      await Promise.race([this.flush(), deadline]);
    } while (!this.shutdown.signal.aborted && this.getStats().buffered);
    clearTimeout(timeout);
    this.failedCount += this.active + this.getStats().buffered;
    this.active = 0;
    this.retry = undefined;
    this.buffer.clear();
  }

  private enqueue(event: TelemetryEvent): void {
    if (this.closed) {
      this.failedCount++;
      return;
    }
    this.buffer.push(event);
    if (this.buffer.size() >= this.batchSize) {
      void this.flush().catch((err) => this.reportError(err));
    }
  }

  private startTimer(): void {
    this.timer = setInterval(() => {
      if (this.retry || this.buffer.size() > 0) {
        void this.flush().catch((err) => this.reportError(err));
      }
    }, this.flushIntervalMs);
    this.timer.unref?.();
  }

  private reportError(err: unknown): void {
    try {
      void Promise.resolve(this.onError?.(err)).catch(() => undefined);
    } catch {
      // Never allow diagnostic callbacks to throw into customer code.
    }
  }
}
