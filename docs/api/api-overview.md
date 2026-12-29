# API Overview

All Core Backend HTTP endpoints are prefixed with `/api/v1`.

## 1. Response & Error Envelope

Defined in `backend/src/utils/apiResponse.ts` and `backend/src/middleware/errorHandler.ts`:

### Success Response

```json
{
  "success": true,
  "data": {}
}
```

### Error Response

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": {}
  }
}
```

## 2. Authentication Schemes

1. **Dashboard / User Routes:** `Authorization: Bearer <JWT>` — verified against user session and workspace membership.
2. **SDK Ingestion Route:** `Authorization: Bearer <PROJECT_API_KEY>` — hashed and matched against `ProjectApiKey` to resolve `projectId` and `workspaceId`.
3. **Internal processing routes** use a dedicated bearer secret + explicit `workspaceId` scope so the Python AI service only accesses authorized tenant data.

## 3. Currently Implemented Endpoints

- [Environment-scoped alert rules, evaluations and events](alerts.md)

### Core Backend (`http://localhost:4000`)

- `GET /api/v1/health` — Returns service status, environment, timestamp, and live PostgreSQL connectivity (`connected` | `disconnected`).

### AI Service (`http://localhost:8000`)

- `GET /health` — Returns FastAPI service status and environment. Use /live for liveness and /ready for processor and vector readiness.

## 4. Endpoint Groups (By Milestone)

| Milestone                         | Route Prefix                                                                                    | Purpose                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Auth & Tenancy                    | `/api/v1/auth`, `/api/v1/workspaces`, `/api/v1/workspaces/:workspaceId/projects`                | Registration, login, workspace & project CRUD               |
| API Keys                          | `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/api-keys`      | Generate, list, rotate, and revoke project keys             |
| Telemetry                         | `/api/v1/telemetry/ingest`                                                                      | Batch telemetry ingestion from `pulseops-node`              |
| Monitoring                        | `/api/v1/workspaces/:workspaceId/projects/:projectId/monitoring/*`                              | Aggregated counts, error rates, p50/p95/p99 latency, errors |
| [Alerts](alerts.md)               | `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/alerts`        | Rules, evaluations and event history                        |
| [Health checks](health-checks.md) | `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/health-checks` | Configure external uptime targets and view results          |
| [Incidents](incidents.md)         | `/api/v1/workspaces/:workspaceId/incidents`                                                     | Lifecycle, evidence, comments, timeline and summary         |
| [Knowledge base](knowledge.md) | `/api/v1/workspaces/:workspaceId/knowledge` | Document lifecycle, processing status and cited semantic search |

## Investigation endpoints

See [incident investigations](investigations.md) for nested request, status, history, evidence, cancellation, review and workspace configuration routes.
