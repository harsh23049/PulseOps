# ADR-001: Modular Monolith & Independent Python AI Service

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseOps requires standard SaaS backend capabilities (authentication, multi-tenant workspaces, API key management, telemetry ingestion, health checks, alert evaluation, and incident tracking) alongside AI-powered incident investigation (Gemini tool-calling) and RAG document indexing (PDF/TXT/MD parsing, chunking, embeddings, and Qdrant vector retrieval).

## Decision

1. **Core Backend as a Modular Monolith (Node.js + Express + TypeScript + Prisma):** All relational business modules live in a single deployable backend under `backend/src/modules/`, sharing one PostgreSQL database and strict tenant authorization middleware.
2. **Independent Python AI Service (FastAPI):** AI investigation and RAG indexing live in `ai-service/` as a separate FastAPI service.
3. **Single Source of Truth for Authorization:** The Node.js core backend owns all user authentication and PostgreSQL access. The Python AI service receives workspace-scoped requests from Node.js and calls back into authorized read-only internal tool endpoints rather than querying tenant tables directly.

## Consequences

- **Pros:** Avoids premature microservice sprawl for core CRUD/monitoring while leveraging Python's strengths for PDF extraction, embeddings, and Gemini/Qdrant workflows.
- **Cons:** Requires maintaining two backend runtimes and securing internal service-to-service communication.
