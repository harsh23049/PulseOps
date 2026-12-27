import { setTimeout as sleep } from 'node:timers/promises';
import type { TelemetryEvent } from './types';

export interface TransportOptions {
  endpointUrl: string;
  apiKey: string;
  events: TelemetryEvent[];
  requestTimeoutMs: number;
  maxRetries: number;
  maxRetryDelayMs: number;
  signal: AbortSignal;
  onRetry: () => void;
  fetchImpl: typeof fetch;
}

function retryDelay(value: string | null, attempt: number, cap: number) {
  const seconds = value && /^\d+$/.test(value) ? Number(value) * 1000 : NaN;
  const requested = Number.isNaN(seconds) ? Date.parse(value ?? '') - Date.now() : seconds;
  return Math.min(
    cap,
    Math.max(requested || 0, 150 * 2 ** attempt + Math.floor(Math.random() * 100)),
  );
}

export async function sendBatchWithRetry(options: TransportOptions) {
  const { signal, events, endpointUrl, apiKey, maxRetries, maxRetryDelayMs, fetchImpl } = options;
  const body = JSON.stringify({ events });
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    if (attempt) options.onRetry();
    let retryAfter: string | null = null;
    let error: unknown;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timeout = setTimeout(cancel, options.requestTimeoutMs);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const response = await fetchImpl(endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body,
        signal: controller.signal,
        redirect: 'error',
      });
      void response.body?.cancel().catch(() => undefined);
      if (response.ok) return { ok: true } as const;
      error = new Error(`PulseOps ingestion responded with status ${response.status}`);
      if (response.status < 500 && response.status !== 429 && response.status !== 408)
        return { ok: false, retryable: false, error, delay: 0 } as const;
      retryAfter = response.headers?.get('retry-after') ?? null;
    } catch (err) {
      error = err;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
    const delay = retryDelay(retryAfter, attempt, maxRetryDelayMs);
    if (attempt >= maxRetries) return { ok: false, retryable: true, error, delay } as const;
    await sleep(delay, undefined, { signal });
  }
}
