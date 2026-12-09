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
  private failedCount = 0;

  constructor(config: PulseOpsConfig) {
    this.apiKey = (config.apiKey || '').trim();
    this.ingestUrl = resolveIngestUrl(config.endpoint || DEFAULT_ENDPOINT);
    this.serviceName = config.serviceName?.trim().slice(0, 100) || undefined;
    this.environment = normalizeEnvironment(config.environment);
    this.batchSize = Math.max(1, Math.min(config.batchSize ?? DEFAULT_BATCH_SIZE, MAX_BATCH_SIZE));
    this.flushIntervalMs = Math.max(100, config.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS);
    this.requestTimeoutMs = Math.max(100, config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
    this.maxRetries = Math.max(0, Math.min(config.maxRetries ?? DEFAULT_MAX_RETRIES, 5));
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

        if ((req as AnnotatedRequest)[PULSEOPS_SKIP_KEY] || res.locals?.pulseopsSkip === true) {
          return;
        }

        try {
          const route = normalizeRoute(req);
          if (isRouteExcluded(route, this.excludeRoutes)) {
            return;
          }

          const durationNs = process.hrtime.bigint() - startedAtNs;
          const durationMs = Math.max(0, Number(durationNs) / 1_000_000);
          const statusCode = timedOut
            ? 504
            : res.statusCode >= 100 && res.statusCode <= 599
              ? res.statusCode
              : 500;

          const attachedError =
            (res as AnnotatedResponse)[PULSEOPS_ERROR_KEY] ?? res.locals?.pulseopsError;
          const errorMeta = timedOut
            ? {
                name: 'RequestLifecycleTimeout',
                code: 'REQUEST_TIMEOUT',
                message: 'Request did not finish within bounded lifecycle timeout',
              }
            : sanitizeError(attachedError);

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
      buffered: this.buffer.size(),
      dropped: this.buffer.getDroppedCount(),
      sent: this.sentCount,
      failed: this.failedCount,
    };
  }

  async flush(): Promise<void> {
    if (!this.enabled) {
      this.buffer.clear();
      return;
    }

    if (this.flushingPromise) {
      await this.flushingPromise;
      if (this.buffer.size() === 0) {
        return;
      }
    }

    const runFlush = async (): Promise<void> => {
      while (this.buffer.size() > 0) {
        const batch = this.buffer.drain(this.batchSize);
        if (batch.length === 0) {
          break;
        }

        const result = await sendBatchWithRetry({
          endpointUrl: this.ingestUrl,
          apiKey: this.apiKey,
          events: batch,
          requestTimeoutMs: this.requestTimeoutMs,
          maxRetries: this.maxRetries,
          fetchImpl: this.fetchImpl,
        });

        if (result.ok) {
          this.sentCount += batch.length;
        } else {
          this.failedCount += batch.length;
          if (result.error) {
            this.reportError(result.error);
          }
          break;
        }
      }
    };

    this.flushingPromise = runFlush().finally(() => {
      this.flushingPromise = null;
    });

    await this.flushingPromise;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    try {
      await this.flush();
    } catch (err) {
      this.reportError(err);
    }
  }

  private enqueue(event: TelemetryEvent): void {
    this.buffer.push(event);
    if (this.buffer.size() >= this.batchSize) {
      void this.flush().catch((err) => this.reportError(err));
    }
  }

  private startTimer(): void {
    this.timer = setInterval(() => {
      if (this.buffer.size() > 0) {
        void this.flush().catch((err) => this.reportError(err));
      }
    }, this.flushIntervalMs);
    this.timer.unref?.();
  }

  private reportError(err: unknown): void {
    try {
      this.onError?.(err);
    } catch {
      // Never allow diagnostic callbacks to throw into customer code.
    }
  }
}
