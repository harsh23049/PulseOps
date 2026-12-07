# ADR-003: PostgreSQL Telemetry Storage & Retention for MVP

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

Telemetry ingestion generates higher write volume than standard SaaS entities. Introducing a dedicated time-series database (such as TimescaleDB or ClickHouse) increases infrastructure complexity, whereas storing unlimited raw events in PostgreSQL without bounds degrades query performance over time.

## Decision

1. **Use PostgreSQL (`TelemetryEvent`) for MVP Telemetry:** Store raw events in PostgreSQL managed by Prisma.
2. **Enforce Composite Indexes:** Index `(projectId, timestamp DESC)`, `(projectId, route, timestamp DESC)`, and `(projectId, statusCode, timestamp DESC)` for fast filtered aggregations.
3. **Compute p95 Latency in SQL:** Use PostgreSQL's `PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)` rather than loading raw rows into application memory.
4. **Enforce Bounded Retention:** Retain raw telemetry events for **7–14 days** via a scheduled cleanup job.

## Consequences

- **Pros:** Zero extra database infrastructure for the MVP while supporting real p95 latency and filtered time-series charts.
- **Cons:** High-scale production deployments beyond the MVP would eventually require partitioning, rollups, or a dedicated time-series store.
