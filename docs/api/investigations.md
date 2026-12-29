# Incident investigations

Base path `/api/v1/workspaces/:workspaceId/incidents/:incidentId/investigations`. Active session bearer authentication and current membership are required. Express resolves the incident through its rule or health check and derives all parent IDs. Responses use the standard API envelope.

| Method | Suffix | Permission and behavior |
| --- | --- | --- |
| GET | /settings | Members see provider availability, model and workspace settings |
| PUT | /settings | Owners and admins replace workspace settings |
| GET | /?page=1 | Members see up to 20 newest records per page including status and usage |
| POST | / | Owners and admins request a run with an empty object. Returns 202 |
| GET | /:id | Members see status, report, evidence, execution metadata and latest 100 reviews |
| POST | /:id/cancel | Owners and admins cancel an unfinished run with an empty object |
| POST | /:id/retry | Owners and admins create another run for a failed investigation |
| POST | /:id/feedback | Members rate and annotate. Owners and admins also review hypotheses |

Settings accept `{"severities":[],"dailyLimit":10,"intervalMinutes":60,"review":false}`. Choose INFO, WARNING or CRITICAL, a rolling daily limit of 1–50 and an automatic interval of 15–1440 minutes. An empty list disables automation. Saving resets the automatic eligibility start time. Review requests change the completion notification.

Feedback accepts `{"action":"CONFIRM","hypothesis":0,"notes":"Validated against traces"}`. ACCEPT, REJECT and CONFIRM require a valid zero-based index. HELPFUL, UNHELPFUL and NOTE omit the index. NOTE requires text. Notes have a 1000-character limit.

Expect 400 on invalid data, 403 on denied roles, 404 for inaccessible nested records, 409 for conflicts, 429 for rate or daily limits and 503 when investigation processing is disabled or unavailable. The shared workspace rate limit is 20 creation, retry, settings and feedback writes per minute. No public API accepts raw evidence, provider instructions or tools.
