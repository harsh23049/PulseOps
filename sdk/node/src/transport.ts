import type { TelemetryEvent } from './types';

export interface TransportOptions {
  endpointUrl: string;
  apiKey: string;
  events: TelemetryEvent[];
  requestTimeoutMs: number;
  maxRetries: number;
  fetchImpl: typeof fetch;
}

export interface TransportResult {
  ok: boolean;
  retryable: boolean;
  status?: number;
  error?: Error;
}

function isPermanentHttpStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function computeBackoffMs(attempt: number): number {
  const baseMs = 150 * 2 ** attempt;
  const jitterMs = Math.floor(Math.random() * 100);
  return Math.min(baseMs + jitterMs, 5000);
}

export async function sendBatchWithRetry(options: TransportOptions): Promise<TransportResult> {
  const { endpointUrl, apiKey, events, requestTimeoutMs, maxRetries, fetchImpl } = options;

  let lastResult: TransportResult = { ok: false, retryable: true };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) {
      await sleep(computeBackoffMs(attempt - 1));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    timer.unref?.();

    try {
      const response = await fetchImpl(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ events }),
        signal: controller.signal,
      });

      if (response.ok) {
        return { ok: true, retryable: false, status: response.status };
      }

      const permanent = isPermanentHttpStatus(response.status);
      lastResult = {
        ok: false,
        retryable: !permanent,
        status: response.status,
        error: new Error(`PulseOps ingestion responded with status ${response.status}`),
      };

      if (permanent) {
        return lastResult;
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error('PulseOps telemetry transport failed');
      lastResult = {
        ok: false,
        retryable: true,
        error,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return lastResult;
}
