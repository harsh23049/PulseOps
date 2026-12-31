# Database Design

PulseOps uses **PostgreSQL** with **Prisma ORM** (`backend/prisma/schema.prisma`) as the relational system of record.

> **Note:** Models will be added incrementally to `schema.prisma` as each milestone is implemented. This document defines the target entity relationships, indexing strategy, and retention rules.

## 1. Entity Relationship Diagram (Target)

```mermaid
erDiagram
    User ||--o{ WorkspaceMember : "joins"
    Workspace ||--o{ WorkspaceMember : "has"
    Workspace ||--o{ Project : "owns"
    Workspace ||--o{ KnowledgeDocument : "owns"

    Project ||--o{ ProjectApiKey : "authenticates via"
    Project ||--o{ TelemetryEvent : "records"
    ProjectEnvironment ||--o{ HealthCheck : "monitored by"
    Project ||--o{ ProjectEnvironment : "contains"
    ProjectEnvironment ||--o{ AlertRule : "configured with"
    AlertRule ||--o{ AlertEvaluation : "records"
    AlertEvaluation ||--o| AlertEvent : "transitions"
    AlertRule |o--o{ Incident : "owns"
    AlertEvent |o--o| IncidentEvent : "linked transition"
    IncidentEvent |o--o{ Notification : "notifies"

    HealthCheck ||--o{ HealthCheckResult : "produces"
    HealthCheck |o--o{ Incident : "owns"
    HealthCheckResult |o--o| Incident : "triggers"
    HealthCheckResult |o--o| IncidentEvent : "linked observation"
    AlertEvent |o--o| Incident : "triggers"

    Incident ||--o{ IncidentComment : "has"
    Incident ||--o{ IncidentEvent : "logs"
    Incident ||--o{ IncidentInvestigation : "analyzed by"

    KnowledgeDocument ||--o{ DocumentChunk : "split into"
```

## 2. Core Entities

| Entity              | Purpose                                  | Key Constraints / Notes                                                                       |
| ------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `User`              | Registered developer account             | Unique `email`; password stored as cryptographic hash (`bcrypt`/`argon2`)                     |
| `Workspace`         | Organization / tenant boundary           | Owns projects and knowledge documents                                                         |
| `WorkspaceMember`   | Maps users to workspaces                 | Composite unique `(workspaceId, userId)`; supports roles (`OWNER`, `MEMBER`)                  |
| `Project`           | Monitored backend service                | Belongs to a `Workspace`; represents one API/service                                          |
| `ProjectApiKey`     | Ingestion credential for SDK             | Stores `keyPrefix` (display) and `keyHash` (SHA-256), plus `revokedAt` and `lastUsedAt`       |
| `TelemetryEvent`    | Individual HTTP request metric           | `projectId`, `method`, `route`, `statusCode`, `durationMs`, `timestamp`, sanitized error info |
| `HealthCheck`       | External uptime check config             | Target URL, interval, timeout, failure threshold                                              |
| `HealthCheckResult` | Outcome of a health-check ping           | Availability, HTTP status, response time, error/timeout flag                                  |
| `AlertRule`         | [Environment detection](alert-engine.md) | Versioned schedule, evaluations and transition events                                         |
| `Incident`          | Tracked service degradation              | OPEN may be acknowledged or resolved. ACKNOWLEDGED may be resolved.                           |
| `IncidentComment`   | Developer investigation notes            | Linked to `Incident` and `User`                                                               |
| `IncidentEvent`     | Audit log of incident events             | Tracks system transitions and user actions                                                    |
| `KnowledgeDocument` | Uploaded workspace doc (PDF/TXT/MD)      | Belongs to `Workspace`; tracks indexing status (`PENDING`, `PROCESSING`, `READY`, `FAILED`)   |
| `DocumentChunk`     | Chunk metadata for RAG                   | References Qdrant point IDs and `workspaceId`                                                 |
| `IncidentInvestigation`   | Saved Gemini analysis                    | Stores prompt version, scoped evidence and validated result                 |

## 3. Indexing & Retention Strategy

- **Telemetry Indexes:** Descending timestamp indexes cover environment, project and environment, workspace, and per-environment route or status code.
- **p95 Latency:** Computed in PostgreSQL using `PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)`.
- **Retention Policy:** Raw telemetry and incident history currently have no automatic cleanup.

## Incident persistence

Migration `20261227120000_incident_lifecycle` normalizes ownership through AlertRule → ProjectEnvironment → Project → Workspace. A partial unique index on ruleId excludes RESOLVED rows. A check requires resolvedAt exactly when resolved. Unique triggerId links the first AlertEvent. IncidentEvent.alertEventId links each processed transition once. Comments and events snapshot display names alongside nullable user references. Assignees reference WorkspaceMember. Notification links to the recipient membership and uniquely pairs incidentEventId with userId. See [incident management](incident-management.md).

## Health checks and typed incident sources

Migration `20261227133000_health_checks` adds HealthCheck (environment, versioned configuration, due time, lease, streaks and cooldown) and HealthCheckResult (check, version, scheduled and execution times, expected and observed status, elapsed milliseconds, outcome, state, transition, skipped slots and notification suppression). Indexes cover due work, leases, environment and chronological history. The unique slot key is checkId, version and scheduledAt.

The source constraint requires exactly the matching pair of alert or check foreign keys. Composite foreign keys verify each trigger belongs to its source. A second partial unique index prevents multiple unresolved incidents per health check. A unique resultId on IncidentEvent links transition evidence. Historical alert rows retain their identifiers, references, comments and inbox records. See [uptime monitoring](uptime-monitoring.md).

## Migration 10

`20261228095726_distributed_dispatch_retention` adds Notification.dispatchPending (false for historical rows) and an index over pending, creation time and ID. New incident notices set the bit in the domain transaction. Timestamp/ID indexes support chronological batches on TelemetryEvent.timestamp, AlertEvaluation.scheduledAt and HealthCheckResult.executedAt. No incident foreign keys or deletion rules changed. See [retention](distributed-workers.md) and [measurements](performance.md).

## Migration 11

`20261228102700_knowledge` adds KnowledgeDocument, KnowledgeDocumentVersion, KnowledgeChunk and DocumentProcessingJob. Composite foreign keys bind project to workspace and environment to project. A check forbids environment scope without a project. A document has a unique storage reference, uploader, scope, archive timestamp, latest generation and nullable active number. Version numbers are unique per document and sequences unique per version. Processing jobs track attempts, due times, leases and completion. The unfinished-job index supports reconciliation. See [knowledge lifecycle](knowledge-base.md).

## Migration 12

IncidentInvestigation links the immutable history of a run to Incident, requester and composite workspace/project/environment keys. One partial unique index guards active incident runs. InvestigationExecution records each attempt. InvestigationEvidence keys snapshots by run and label. InvestigationFeedback stores append-only reviews with nullable author references. InvestigationSettings stores workspace limits and optional severity triggers. Notification has a unique investigation and user pair. See [retention and recovery](investigations.md).

## Migration 13 · 20261229010000_product

MailDelivery stores purpose, user reference, optional invitation or unique notification ID, unique token digest, lease deadline, attempt count and terminal timestamps. The worker rechecks soft references before dispatch. User incidentMail and investigationMail default off. Existing email_verified values remain unchanged. InvestigationSettings.dailyTokens controls the rolling cap. InvestigationExecution adds dispatchedAt, reserved and nullable provider input, output and total counts. Earlier rows have no reconstructed usage.

## Release operation

All 13 migrations deploy through a dedicated one-shot container with a direct DATABASE_URL. No replica migrates at application startup. Local Compose provisions the runtime role on a fresh volume with roles.sql. Use distinct credentials and a five-connection pool per process. See [backup and restoration](../operations.md#backup-and-restoration) for the separate restore procedure. Never reset production.
