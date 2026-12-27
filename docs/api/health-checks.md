# Health check API

Use a session-bound bearer token under `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/health-checks`. The server checks the workspace membership, permission and complete environment hierarchy. Responses use the normal success and error envelopes.

| Method | Relative path  | Access       | Purpose                                                                                                 |
| ------ | -------------- | ------------ | ------------------------------------------------------------------------------------------------------- |
| POST   | /              | OWNER, ADMIN | Create and return a check (201)                                                                         |
| GET    | /              | All members  | Page of checks, latest observations, analytics, state counts, limits and five recent downtime incidents |
| GET    | /:id           | All members  | Configuration, schedule and current streaks                                                             |
| PATCH  | /:id           | OWNER, ADMIN | Supply the current version and changed fields, including enabled                                        |
| DELETE | /:id           | OWNER, ADMIN | Archive without deleting history                                                                        |
| GET    | /:id/results   | All members  | Recent results with sanitized outcomes                                                                  |
| GET    | /:id/analytics | All members  | Window counts, observed uptime, average, P95, coverage, episodes and last outcome timestamps            |
| GET    | /:id/incidents | All members  | Related incidents, latest detection first                                                               |

## Create example

Replace the example URL with an authorized public endpoint. Use a non-sensitive path. The URL and description are visible to members.

```json
{
  "name": "Checkout readiness",
  "description": "Public readiness endpoint",
  "url": "https://example.com/health",
  "method": "GET",
  "expectedStatus": 200,
  "timeoutMs": 3000,
  "intervalSeconds": 60,
  "failureCount": 3,
  "recoveryCount": 2,
  "severity": "WARNING",
  "cooldownSeconds": 300,
  "enabled": true
}
```

Only name (1–100 characters) and URL (up to 2048) are required. Description is optional up to 500 characters. GET and HEAD support one exact status from 200 through 599. Each threshold is 1–100. Severity is INFO, WARNING or CRITICAL. Cooldown is 0–86400 seconds. The interval cannot exceed 86400 seconds. Timeout is at least 250 ms and cannot exceed the interval or configured maximum. See [deployment settings and destination policy](../architecture/uptime-monitoring.md).

Use `{"version":1,"enabled":false}` to stop a check. A stop-only request and archive remain possible after a target becomes unsafe. Other edits revalidate the complete configuration. Errors include 400 for invalid input or prohibited endpoints, 401 for invalid sessions, 403 for denied actions, 404 for scope mismatch and 409 for stale versions or capacity limits. There is no manual execution route.

Paged responses contain items, total, page (1–10000, default 1) and limit (1–100, default 20). Sorting is descending by creation, execution or detection time with ID as tie-breaker. List filters include state and severity. Results support failure filtering. Lists, results and analytics accept range of 1h, 24h (default), 7d or 30d. State totals and recent incidents cover the environment independently of list filters. Archived checks disappear from check routes. Their incidents and linked observations remain available through [incident APIs](incidents.md).
