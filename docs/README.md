# PulseOps Documentation

Welcome to the engineering documentation for **PulseOps** — an AI-powered API monitoring, observability, and incident management platform.

## Contents

### Architecture

- [System Overview](architecture/system-overview.md) — Monorepo components, module boundaries, telemetry flow, AI/RAG flow, and multi-tenancy model.
- [Database Design](architecture/database-design.md) — Conceptual data model, entity relationships, indexing strategy, and telemetry retention policy.

### API Reference

- [API Overview](api/api-overview.md) — Response envelopes, authentication schemes, live health endpoints, and planned endpoint groups.

### Architecture Decision Records (ADRs)

- [ADR-001: Modular Monolith & Independent Python AI Service](decisions/001-modular-monolith-and-ai-service.md)
- [ADR-002: Deferring Redis/BullMQ & Incremental Real-Time Updates](decisions/002-deferred-redis-and-incremental-realtime.md)
- [ADR-003: PostgreSQL Telemetry Storage & Retention for MVP](decisions/003-postgres-telemetry-retention.md)
