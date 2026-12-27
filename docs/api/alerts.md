# Environment alerts API

Use an access JWT and the standard PulseOps response envelope. The base URL is
`/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/alerts`.
Workspace members with project read permission can read rules and history. Owners and admins have `alert:manage`. The server verifies the entire workspace, project and environment chain and the rule's environment. API keys cannot manage alerts.

| Method and suffix         | Effect                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| POST /                    | Create, returning the rule with HTTP 201                                                    |
| GET /                     | List newest first, optional state, severity and enabled=true or false                       |
| GET /:alertId             | Current rule, state, active flag, counters, lastValue, lastEvaluatedAt and nextEvaluationAt |
| PATCH /:alertId           | Supply the current version and at least one changed field                                   |
| DELETE /:alertId          | Archive, disable and remove from ordinary reads, retaining history                          |
| GET /:alertId/evaluations | Newest first, optional outcome BREACH, HEALTHY or INSUFFICIENT_DATA                         |
| GET /:alertId/events      | Newest first, optional type BREACH or RECOVERY, includes evaluation snapshot                |

List and history endpoints take `page` (1–10000) and `limit` (1–50), defaulting to 1 and 20. The response data contains items, page, limit and total. Invalid input returns 400, missing authentication 401, permission denial 403 and inaccessible child resources 404. Stale versions and the 50 unarchived rules per environment limit return 409. Disabled rules count toward the limit.

## Rule creation

```json
{
  "name": "Checkout failures",
  "description": "Production payment API",
  "metric": "ERROR_RATE",
  "operator": "GTE",
  "threshold": 5,
  "windowSeconds": 300,
  "frequencySeconds": 60,
  "minSamples": 20,
  "breachCount": 2,
  "recoveryCount": 2,
  "severity": "CRITICAL",
  "cooldownSeconds": 300,
  "enabled": true
}
```

Required fields are name (1–100 trimmed characters), metric, operator and threshold. Description accepts null or up to 500 characters. Supported comparisons are GT, GTE, LT and LTE.

| Metric                                | Threshold and semantics                                    |
| ------------------------------------- | ---------------------------------------------------------- |
| ERROR_RATE                            | 0–100 percent of completed requests returning HTTP 500–599 |
| AVG_LATENCY, P95_LATENCY, P99_LATENCY | 0–86400000 ms                                              |
| ERROR_COUNT, REQUEST_COUNT            | 0–1000000000 whole responses, 5xx only or all respectively |

All timing and sample settings are integers. Window is 5–86400 seconds (default 300). Frequency is 5–3600 seconds (default 60) and cannot exceed the window. Minimum samples are 1–1000000 (default 1). Breach and recovery counts are 1–100 (default 1 each). Cooldown is 0–86400 seconds (default 300). Severity is INFO, WARNING (default) or CRITICAL. Rules start enabled unless specified otherwise.

Disable with `{"version":1,"enabled":false}`. Use the new version returned by PATCH when enabling again. A successful edit starts a new detection sequence. See [engine semantics](../architecture/alert-engine.md).
