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
    Project ||--o{ HealthCheck : "monitored by"
    Project ||--o{ ProjectEnvironment : "contains"
    ProjectEnvironment ||--o{ AlertRule : "configured with"
    AlertRule ||--o{ AlertEvaluation : "records"
    AlertEvaluation ||--o| AlertEvent : "transitions"
    Project ||--o{ Incident : "experiences"

    HealthCheck ||--o{ HealthCheckResult : "produces"
    AlertEvent ||--o| Incident : "planned integration"

    Incident ||--o{ IncidentComment : "has"
    Incident ||--o{ IncidentTimeline : "logs"
    Incident ||--o{ AiInvestigation : "analyzed by"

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
| `Incident`          | Tracked service degradation              | Lifecycle: `OPEN -> ACKNOWLEDGED -> INVESTIGATING -> RESOLVED`                                |
| `IncidentComment`   | Developer investigation notes            | Linked to `Incident` and `User`                                                               |
| `IncidentTimeline`  | Audit log of incident events             | Tracks creation, status changes, and AI investigations                                        |
| `KnowledgeDocument` | Uploaded workspace doc (PDF/TXT/MD)      | Belongs to `Workspace`; tracks indexing status (`PENDING`, `PROCESSING`, `READY`, `FAILED`)   |
| `DocumentChunk`     | Chunk metadata for RAG                   | References Qdrant point IDs and `workspaceId`                                                 |
| `AiInvestigation`   | Saved Gemini analysis                    | Linked to `Incident`; stores prompt, retrieved evidence summary, and response                 |

## 3. Indexing & Retention Strategy

- **Telemetry Indexes:** Composite indexes on `(projectId, timestamp DESC)`, `(projectId, route, timestamp DESC)`, and `(projectId, statusCode, timestamp DESC)` to keep dashboard queries fast.
- **p95 Latency:** Computed in PostgreSQL using `PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)`.
- **Retention Policy:** Raw `TelemetryEvent` rows are retained for **7–14 days** in the MVP, enforced by a scheduled cleanup job to prevent unbounded table growth.
