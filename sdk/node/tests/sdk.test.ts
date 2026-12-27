import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PulseOps, type TelemetryEvent } from '../src';

function createMockResponse(status: number): Response {
  return new Response(JSON.stringify({ success: status < 400 }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function startServer(app: express.Express): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function sendHttpRequest(
  server: http.Server,
  method: string,
  path: string,
  options?: { headers?: Record<string, string>; body?: string },
): Promise<number> {
  const addr = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: options?.headers,
    body: options?.body,
  });
  await res.text();
  return res.status;
}

describe('pulseops-node SDK', () => {
  const openServers: http.Server[] = [];

  afterEach(async () => {
    while (openServers.length > 0) {
      const server = openServers.pop();
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  it('captures normalized route metadata, excludes query strings/secrets, respects exclusions and opt-out', async () => {
    const capturedBatches: TelemetryEvent[][] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { events: TelemetryEvent[] };
      capturedBatches.push(parsed.events);
      return createMockResponse(202);
    });

    const sdk = new PulseOps({
      apiKey: 'po_live_test_key_123456',
      endpoint: 'http://localhost:4000',
      serviceName: 'billing-api',
      environment: 'production',
      batchSize: 10,
      flushIntervalMs: 60_000,
      excludeRoutes: ['/health'],
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const app = express();
    app.use(express.json());
    app.use(sdk.middleware());

    app.get('/health', (_req, res) => res.json({ ok: true }));
    app.get('/api/users/:id', (_req, res) => res.json({ ok: true }));
    app.get('/api/opt-out', (req, res) => {
      sdk.ignoreRequest(req);
      res.json({ ok: true });
    });
    app.post('/api/orders', () => {
      throw Object.assign(
        new Error('Failed with Bearer secret_jwt_token and password=supersecret'),
        {
          code: 'ECONNREFUSED',
        },
      );
    });
    app.use(sdk.errorMiddleware());
    app.use(
      (
        _err: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(500).json({ error: 'internal' });
      },
    );

    const server = await startServer(app);
    openServers.push(server);

    await sendHttpRequest(server, 'GET', '/health');
    await sendHttpRequest(server, 'GET', '/api/opt-out');
    await sendHttpRequest(server, 'GET', '/api/users/42?token=secret_query_param', {
      headers: {
        Authorization: 'Bearer customer_user_jwt',
        Cookie: 'session=abc',
      },
    });
    await sendHttpRequest(server, 'POST', '/api/orders', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cardNumber: '4111111111111111' }),
    });

    await sdk.close();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const events = capturedBatches.flat();
    expect(events).toHaveLength(2);

    const userEvent = events.find((e) => e.route === '/api/users/:id');
    expect(userEvent).toBeDefined();
    expect(userEvent?.method).toBe('GET');
    expect(userEvent?.statusCode).toBe(200);
    expect(userEvent?.schemaVersion).toBe(1);
    expect(userEvent?.service).toBe('billing-api');
    expect(userEvent?.environment).toBe('PRODUCTION');
    expect(userEvent?.durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(userEvent)).not.toContain('secret_query_param');
    expect(JSON.stringify(userEvent)).not.toContain('customer_user_jwt');

    const orderEvent = events.find((e) => e.route === '/api/orders');
    expect(orderEvent?.statusCode).toBe(500);
    expect(orderEvent?.error?.code).toBe('ECONNREFUSED');
    expect(orderEvent?.error?.message).toContain('Bearer [REDACTED]');
    expect(orderEvent?.error?.message).toContain('password=[REDACTED]');
    expect(orderEvent?.error).not.toHaveProperty('stack');
    expect(JSON.stringify(orderEvent)).not.toContain('4111111111111111');
  });

  it('enforces bounded buffer capacity and drops oldest events on overflow', async () => {
    const sentEvents: TelemetryEvent[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { events: TelemetryEvent[] };
      sentEvents.push(...parsed.events);
      return createMockResponse(202);
    });

    const sdk = new PulseOps({
      apiKey: 'po_live_test_key_123456',
      maxBufferSize: 3,
      batchSize: 10,
      flushIntervalMs: 60_000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const app = express();
    app.use(sdk.middleware());
    app.get('/items/:id', (_req, res) => res.sendStatus(200));

    const server = await startServer(app);
    openServers.push(server);

    for (let i = 1; i <= 5; i += 1) {
      await sendHttpRequest(server, 'GET', `/items/${i}`);
    }

    const statsBeforeFlush = sdk.getStats();
    expect(statsBeforeFlush.buffered).toBe(3);
    expect(statsBeforeFlush.dropped).toBe(2);

    await sdk.close();
    expect(sentEvents).toHaveLength(3);
  });

  it('retries transient 503 failures up to maxRetries without crashing and never retries permanent 401 failures', async () => {
    const transientFetch = vi.fn(async () => createMockResponse(503));
    const onError = vi.fn();

    const transientSdk = new PulseOps({
      apiKey: 'po_live_test_key_123456',
      maxRetries: 2,
      flushIntervalMs: 60_000,
      onError,
      fetchImpl: transientFetch as unknown as typeof fetch,
    });

    const app1 = express();
    app1.use(transientSdk.middleware());
    app1.get('/ping', (_req, res) => res.json({ ok: true }));
    const server1 = await startServer(app1);
    openServers.push(server1);

    const status1 = await sendHttpRequest(server1, 'GET', '/ping');
    expect(status1).toBe(200);
    await transientSdk.close();

    // 1 initial attempt + 2 retries = 3 calls
    expect(transientFetch).toHaveBeenCalledTimes(3);
    expect(transientSdk.getStats().failed).toBe(1);
    expect(onError).toHaveBeenCalled();

    const permanentFetch = vi.fn(async () => createMockResponse(401));
    const permanentSdk = new PulseOps({
      apiKey: 'po_live_invalid',
      maxRetries: 3,
      flushIntervalMs: 60_000,
      fetchImpl: permanentFetch as unknown as typeof fetch,
    });

    const app2 = express();
    app2.use(permanentSdk.middleware());
    app2.get('/ping', (_req, res) => res.json({ ok: true }));
    const server2 = await startServer(app2);
    openServers.push(server2);

    const status2 = await sendHttpRequest(server2, 'GET', '/ping');
    expect(status2).toBe(200);
    await permanentSdk.close();

    expect(permanentFetch).toHaveBeenCalledTimes(1);
  });
});

describe('SDK delivery and privacy', () => {
  async function capture(
    fetchImpl: typeof fetch,
    options: Partial<ConstructorParameters<typeof PulseOps>[0]> = {},
  ) {
    const sdk = new PulseOps({
      apiKey: 'fixture',
      maxRetries: 0,
      maxRetryDelayMs: 20,
      fetchImpl,
      ...options,
    });
    const app = express();
    app.use(sdk.middleware());
    app.get('/users/:id', (_req, res) => res.sendStatus(200));
    const server = await startServer(app);
    try {
      await sendHttpRequest(server, 'GET', '/users/secret?token=hidden');
    } finally {
      server.close();
    }
    return sdk;
  }
  it('serializes concurrent flushes and recovers network failure once with the same ID', async () => {
    const bodies: string[] = [];
    const sdk = await capture(async (_, init) => {
      bodies.push(String(init?.body));
      if (bodies.length === 1) throw new Error('offline');
      return createMockResponse(202);
    });
    await Promise.all([sdk.flush(), sdk.flush(), sdk.flush()]);
    expect(bodies).toHaveLength(1);
    expect(sdk.getStats().buffered).toBe(1);
    await sdk.close();
    expect(bodies).toEqual([bodies[0], bodies[0]]);
    expect(bodies[0]).not.toMatch(/secret|hidden/);
    expect(sdk.getStats()).toMatchObject({ sent: 1, retried: 1, dropped: 0, buffered: 0 });
  });
  it('caps Retry-After and limits replay on persistent 429', async () => {
    const sdk = await capture(
      async () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
    );
    const start = Date.now();
    await sdk.flush();
    await sdk.flush();
    await sdk.close();
    expect(Date.now() - start).toBeGreaterThanOrEqual(15);
    expect(sdk.getStats()).toMatchObject({ sent: 0, retried: 1, dropped: 1, failed: 1 });
  });
  it('waits for Retry-After before retrying a throttled upload', async () => {
    let calls = 0;
    const sdk = await capture(
      async () =>
        ++calls === 1
          ? new Response(null, { status: 429, headers: { 'Retry-After': '1' } })
          : createMockResponse(202),
      { maxRetries: 1, maxRetryDelayMs: 2000 },
    );
    vi.useFakeTimers();
    try {
      const flushing = sdk.flush();
      await vi.advanceTimersByTimeAsync(999);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await flushing;
      expect(sdk.getStats()).toMatchObject({ sent: 1, retried: 1 });
    } finally {
      vi.useRealTimers();
      await sdk.close();
    }
  });
  it('drops permanent errors without replay', async () => {
    const sdk = await capture(async () => createMockResponse(400), { maxRetries: 3 });
    await sdk.flush();
    await sdk.close();
    expect(sdk.getStats()).toMatchObject({ retried: 0, dropped: 1 });
  });
  it('bounds final flushing even with a non-cooperative transport', async () => {
    const sdk = await capture(() => new Promise(() => {}), { shutdownTimeoutMs: 40 });
    await Promise.all([sdk.close(), sdk.close()]);
    expect(sdk.getStats()).toMatchObject({ sent: 0, buffered: 0, dropped: 1 });
  });
  it('omits resolved mounts, unmatched paths and arbitrary error fields', async () => {
    const events: TelemetryEvent[] = [];
    const sdk = new PulseOps({
      apiKey: 'fixture',
      fetchImpl: async (_, init) => {
        events.push(...JSON.parse(String(init?.body)).events);
        return createMockResponse(202);
      },
    });
    const app = express();
    app.use(sdk.middleware());
    const router = express.Router();
    router.get('/items/:id', (_req, res) => {
      res.locals.pulseopsError = {
        name: 'private@example.com',
        code: 'opaqueSecret',
        message: 'private opaqueSecret',
        stack: 'private',
      };
      res.sendStatus(500);
    });
    app.use('/:tenant', router);
    const server = await startServer(app);
    try {
      await sendHttpRequest(server, 'GET', '/private/items/opaqueSecret');
      await sendHttpRequest(server, 'GET', '/reset/private@example.com?token=opaqueSecret');
      await sdk.close();
      expect(events.map((e) => e.route)).toEqual(['/:mount/items/:id', '/:unmatched']);
      expect(JSON.stringify(events)).not.toMatch(/private|opaqueSecret/);
    } finally {
      server.close();
    }
  });
  it('counts premature close and timeout once without emitting synthetic statuses', async () => {
    const fetchImpl = vi.fn(async () => createMockResponse(202));
    const sdk = new PulseOps({ apiKey: 'fixture', fetchImpl, requestLifecycleTimeoutMs: 100 });
    const app = express();
    app.use(sdk.middleware());
    app.get('/abort', (_req, res) => res.destroy());
    app.get('/late', (_req, res) => setTimeout(() => res.sendStatus(200), 160));
    const server = await startServer(app);
    try {
      await expect(sendHttpRequest(server, 'GET', '/abort')).rejects.toThrow();
      await sendHttpRequest(server, 'GET', '/late');
      await sdk.close();
      expect(sdk.getStats()).toMatchObject({ aborted: 1, timedOut: 1 });
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });
});
