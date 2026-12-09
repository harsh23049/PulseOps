# PulseOps Telemetry Event Contract (v1)

This document is the shared contract between the `pulseops-node` SDK and the PulseOps ingestion backend (`POST /api/v1/telemetry/ingest`). Both sides must enforce these exact rules so the SDK and backend cannot silently drift apart.

## Batch Request Envelope

```http
POST /api/v1/telemetry/ingest
Authorization: Bearer <PROJECT_ENVIRONMENT_API_KEY>
Content-Type: application/json
```

```json
{
  "events": [
    {
      "eventId": "550e8400-e29b-41d4-a716-446655440000",
      "schemaVersion": 1,
      "timestamp": "2026-12-09T18:00:00.000Z",
      "method": "GET",
      "route": "/api/users/:id",
      "statusCode": 200,
      "durationMs": 42.5,
      "service": "demo-customer-app",
      "environment": "PRODUCTION",
      "error": {
        "name": "DatabaseTimeoutError",
        "code": "ETIMEDOUT",
        "message": "Upstream query timed out"
      }
    }
  ]
}
```

## Validation & Limits

| Field / Rule | Constraint | Notes |
| --- | --- | --- |
| Request body size | Max `256 KB` | Enforced by Express JSON parser on `/api/v1/telemetry/ingest` |
| `events` array | `1..100` items | All-or-nothing batch validation |
| `eventId` | Non-empty string, `1..64` chars, `[A-Za-z0-9_-]` | Used for idempotent deduplication scoped to `(environmentId, eventId)` |
| `schemaVersion` | Integer literal `1` | Rejects unsupported versions |
| `timestamp` | Valid ISO-8601 datetime | Clock-skew bounds: max `5 minutes` in the future, max `30 days` in the past |
| `method` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` | Uppercase HTTP method |
| `route` | String `1..256` chars, starts with `/`, no `?` or `#` | Normalized route pattern (e.g. `/api/users/:id`), never query strings |
| `statusCode` | Integer `100..599` | HTTP response status code |
| `durationMs` | Finite number `>= 0` and `<= 86400000` | Request duration in milliseconds |
| `service` | Optional string `1..100` chars | Customer service name |
| `environment` | Optional `DEVELOPMENT \| STAGING \| PRODUCTION` | Informational only; authoritative environment is derived from the API key |
| `error` | Optional object (`name` `<=120`, `code` `<=64`, `message` `<=300`) | Sanitized error metadata only; never stack traces |

## Tenant Isolation & Semantics

- Client-supplied `workspaceId`, `projectId`, or `environmentId` are never trusted or accepted as authoritative; identity is derived exclusively from the verified `ProjectApiKey`.
- **All-or-nothing validation**: If any event in a batch fails schema validation, the entire batch returns `400` (`VALIDATION_ERROR`) so invalid batches never silently appear successful.
- **Idempotency**: Duplicate `eventId`s within the same environment are safely ignored via `ON CONFLICT DO NOTHING` (`skipDuplicates: true`).
- **Error classification**: HTTP `500..599` status codes are classified as server errors (`failedRequests`).
