# PulseOps Node.js SDK (`pulseops-node`)

Official non-blocking Express.js telemetry SDK for PulseOps.

## Installation

```bash
npm install pulseops-node
```

## Minimal Express Integration

```javascript
const express = require('express');
const { PulseOps } = require('pulseops-node');

const app = express();

const pulseops = new PulseOps({
  apiKey: process.env.PULSEOPS_API_KEY,
  endpoint: process.env.PULSEOPS_ENDPOINT || 'http://localhost:4000',
  serviceName: 'payment-service',
  environment: process.env.NODE_ENV === 'production' ? 'PRODUCTION' : 'DEVELOPMENT',
  excludeRoutes: ['/health'],
});

app.use(pulseops.middleware());

app.get('/api/payments/:id', (req, res) => {
  res.json({ id: req.params.id });
});

// Optional: attach sanitized error metadata on unhandled Express errors
app.use(pulseops.errorMiddleware());

const server = app.listen(5000);

process.on('SIGTERM', async () => {
  const deadline = setTimeout(() => server.closeAllConnections(), 5000);
  await new Promise((resolve) => server.close(resolve));
  clearTimeout(deadline);
  await pulseops.close();
});
```

## Configuration Options

| Option                      | Default                 | Description                                                                                                                        |
| --------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`                    | required                | Environment-scoped `po_live_...` project API key.                                                                                  |
| `endpoint`                  | `http://localhost:4000` | PulseOps backend base URL or full `/api/v1/telemetry/ingest` URL.                                                                  |
| `serviceName`               | `undefined`             | Optional logical service name (max 100 chars).                                                                                     |
| `environment`               | `undefined`             | Optional `DEVELOPMENT \| STAGING \| PRODUCTION` label (informational; backend derives authoritative environment from the API key). |
| `batchSize`                 | `25`                    | Max events per batch (`1..100`).                                                                                                   |
| `flushIntervalMs`           | `5000`                  | Background flush interval in milliseconds.                                                                                         |
| `maxBufferSize`             | `1000`                  | Bounded in-memory queue capacity; oldest events are dropped when full.                                                             |
| `requestTimeoutMs`          | `5000`                  | HTTP timeout per ingestion request.                                                                                                |
| `maxRetries`                | `3`                     | Retry count with exponential backoff + jitter for transient failures (`429`, `5xx`, network errors).                               |
| `requestLifecycleTimeoutMs` | `60000`                 | Stop observing and count an incomplete request locally.                                                                            |
| `excludeRoutes`             | `[]`                    | Array of route prefixes (`string`) or `RegExp` patterns to skip.                                                                   |
| `enabled`                   | `true`                  | Set `false` to disable telemetry capture. Automatically disabled if `apiKey` is empty.                                             |
| `onError`                   | `undefined`             | Optional non-throwing callback for transport diagnostics.                                                                          |

## Captured vs. Excluded Data

**Captured:**

- HTTP method, normalized route pattern (e.g. `/api/users/:id`), HTTP status code, duration in ms, ISO-8601 timestamp, `eventId`, `schemaVersion`, optional `service`, and sanitized error metadata (`name`, `code`, redacted `message`).

**Never captured by default:**

- Query strings or URL fragments
- Request or response bodies
- `Authorization` headers, cookies, API keys, passwords, payment details
- Raw stack traces

Use `pulseops.ignoreRequest(req)` inside a route handler to opt out of recording a specific request.

## Privacy and request outcomes

Use static route templates and a non-sensitive service name. The SDK masks resolved router prefixes as `/:mount`, preserving the leaf template, and groups unmatched paths under `/:unmatched`. Different mounts with identical leaf templates can share an aggregate. Error names and codes are allowlisted. Unknown names become Error, unknown codes are omitted and messages contain only redaction markers.

Only completed responses contribute to monitoring. Premature closure increments `aborted` and an expired lifecycle timer increments `timedOut`. Neither produces a status or event, even if a response finishes later.

## Delivery guarantees

Delivery is best effort in memory. Concurrent flushes share one operation. The queue holds up to `maxBufferSize` events plus one active or reserved batch of up to 100. Network errors, 408, 429 and 5xx responses use up to `maxRetries` immediate retries with exponential backoff and jitter. Retry-After seconds and dates are honored up to `maxRetryDelayMs` (default 5000, maximum 60000). After exhaustion one batch may be replayed once on the next flush with its original IDs and retry budget. Other 4xx responses are terminal.

Drain HTTP requests first. `close()` stops intake, attempts a final flush without reserving new replays and abandons outstanding work after `shutdownTimeoutMs` (default 5000, maximum 60000). Custom fetch implementations should honor abort signals. Shutdown, permanent errors, overflow or crashes can lose data. Lost acknowledgments can cause resends. The backend deduplicates per environment and event ID. There is no durable or exactly-once guarantee.

`getStats()` reports acknowledged events in `sent` (including deduplicated events), additional event attempts in `retried`, queued and reserved events in `buffered` (excluding in-flight uploads), terminal delivery losses in `failed`, and overflow plus terminal losses in `dropped`. A lost acknowledgment can leave an event counted as failed even if the backend persisted it.

## Troubleshooting & Known Limitations

- **Telemetry not appearing on dashboard:** Verify `PULSEOPS_API_KEY` matches the active environment selected in PulseOps, `endpoint` is reachable from the customer app, and the route is not in `excludeRoutes`.
- **In-memory buffering:** Buffered events that have not yet flushed are lost if the Node.js process is terminated abruptly (`SIGKILL`). Always call `await pulseops.close()` on `SIGTERM`/`SIGINT`.
- **Rate limiting:** Backend ingestion rate limiting is currently in-memory per backend instance (`TELEMETRY_INGEST_RATE_LIMIT`, default `120` req/min per IP).
- **Data retention:** Automatic TTL cleanup / partitioning of `telemetry_events` is not yet scheduled in this MVP.
