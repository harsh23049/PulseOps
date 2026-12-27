# Incident API

Use a session-bound bearer access token. All paths below are relative to `/api/v1/workspaces/:workspaceId/incidents`. Responses use the standard success envelope with a `data` field. Workspace membership is checked for every request. The incident's alert rule or health check determines the environment, project and workspace.

| Method and path       | Input or result                                                                                                        | MEMBER | ADMIN | OWNER |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------ | ----- | ----- |
| GET /                 | Filtered page, latest detection first                                                                                  | yes    | yes   | yes   |
| GET /summary          | OPEN, ACKNOWLEDGED, RESOLVED and criticalActive counts                                                                 | yes    | yes   | yes   |
| GET /:id              | Includes rule and trigger.evaluation or healthCheck and healthTrigger, plus environment, project, assignee and version | yes    | yes   | yes   |
| GET /:id/timeline     | Timeline in descending sequence order                                                                                  | yes    | yes   | yes   |
| GET /:id/events       | Linked timeline entries with alertEvent.evaluation or result                                                           | yes    | yes   | yes   |
| GET /:id/comments     | Newest comments first                                                                                                  | yes    | yes   | yes   |
| POST /:id/comments    | `{"body":"Checking the latest deployment"}` returns 201                                                                | yes    | yes   | yes   |
| POST /:id/acknowledge | `{"version":1}`                                                                                                        | yes    | yes   | yes   |
| POST /:id/assign      | version and assigneeId (membership UUID or null)                                                                       | no     | yes   | yes   |
| POST /:id/severity    | version and severity (INFO, WARNING or CRITICAL)                                                                       | no     | yes   | yes   |
| POST /:id/resolve     | version and optional resolutionNotes                                                                                   | no     | no    | yes   |

List and summary accept projectId, environmentId, status, severity, assigneeId, source (ALERT_RULE or HEALTH_CHECK) and inclusive detection timestamps from and to in ISO 8601 with zone. Critical active counts unresolved critical incidents, including recovered ones awaiting review. Pages return items, total, page (1–10000, default 1) and limit (1–100, default 20). IDs break timestamp ties. Offset pages can shift during writes.

Comments and resolution notes are trimmed plain text, 1–2000 characters when provided. Never include secrets. Only comments may be added after resolution. Use the latest returned version for edits. Refresh after HTTP 409 for a stale version, repeated update or invalid transition. Other errors include 400 for validation, 401 for invalid sessions, 403 for missing permissions and 404 for missing or mismatched resources. See [condition and workflow semantics](../architecture/incident-management.md).
