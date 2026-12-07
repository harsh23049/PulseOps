# ADR-002: Deferring Redis/BullMQ & Incremental Real-Time Updates

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseOps needs periodic background work (external health checks, alert rule evaluation, telemetry retention cleanup, and RAG document indexing) as well as live dashboard updates. Introducing Redis, BullMQ, and full WebSocket event broadcasting on Day 1 adds operational and deployment overhead.

## Decision

1. **Defer Redis and BullMQ** until background job volume or multi-instance horizontal scaling requires a distributed queue. Empty placeholder directories (`backend/src/infrastructure/redis/`, `backend/src/jobs/`) are preserved for clean future adoption.
2. **Prepare Socket.IO Wiring Without Premature Event Broadcasting:** Socket.IO is initialized on the HTTP server (`backend/src/sockets/index.ts`) and `socket.io-client` is installed in the frontend, while initial dashboard views can rely on TanStack Query polling/refetching until real-time incident/metric push events are needed.

## Consequences

- **Pros:** Keeps local development and MVP deployment minimal (Node.js + PostgreSQL + FastAPI) and reduces failure points during the 14-day build.
- **Cons:** In-process schedulers assume a single backend instance during the MVP phase.
