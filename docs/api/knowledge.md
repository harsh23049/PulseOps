# Knowledge API

Use an active user bearer token at `/api/v1/workspaces/:workspaceId/knowledge`. Responses follow the standard success/error envelope.

| Method and suffix | Access | Behavior |
| --- | --- | --- |
| GET / | Member | List rows, total, workspace status groups with storage totals, indexed chunk count |
| POST / | Admin or owner | Multipart file, title and category, optional projectId and environmentId. Returns 202 with queued metadata |
| GET /:id | Member | Metadata, active version, latest state, error and processing details |
| GET /:id/chunks | Member | Active preview, 10 chunks per page |
| PATCH /:id | Admin or owner | Replace title and category |
| POST /:id/retry | Admin or owner | Retry FAILED |
| POST /:id/reindex | Admin or owner | Reprocess READY from original bytes |
| DELETE /:id | Admin or owner | Immediately archive and schedule cleanup |
| POST /search | Member | Retrieve cited evidence |

List filters include projectId, environmentId, state and category. Omitted scopes include descendants in lists. Rows sort by creation time then ID descending. Page starts at 1 and limit defaults to 12, maximum 30. Categories are RUNBOOK, ARCHITECTURE, INCIDENT_REPORT, TROUBLESHOOTING, API_DOCUMENTATION and GENERAL. Upload one UTF-8 .md or .txt, or a text .pdf up to 2 MiB. Title length is 1–140 characters. Duplicate content in the same scope and quota conflicts return 409.

Search takes JSON with query (1–500 characters), optional projectId, environmentId, category, limit (default 5, maximum 10), threshold (0–1, default 0.3) and budget (100–24,000 JavaScript string units, default 12,000). Search includes broader scopes only. Results include content, documentId, title, version, id, page, heading, sequence, citation and cosine score. Scores are similarities, never probabilities. An empty result has empty=true. Failure to contact the processor returns 503.

Management limits are 20/minute per client and 60/minute per workspace. Search limits are 40/minute per client and 120/minute per workspace. Existing workspace mutation limits also apply. See [architecture and recovery](../architecture/knowledge-base.md).
