# System Overview

## 1. Product Goal

PulseOps helps engineering teams monitor backend APIs, detect failures and latency degradation, manage incidents, and investigate root causes using an AI assistant backed by real telemetry and workspace-isolated documentation (RAG).

The current implementation runs [API and worker processes](distributed-workers.md) from one backend package with PostgreSQL, Redis and BullMQ. FastAPI performs [knowledge processing and retrieval](knowledge-base.md) with local MiniLM and Qdrant. The [optional Gemini investigation workflow](investigations.md) uses fixed read-only evidence collection. Autonomous agents remain out of scope.

## 2. Monorepo Components

| Component             | Path                 | Stack                                                                             | Role                                                                                                  |
| --------------------- | -------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Frontend**          | `frontend/`          | React, TypeScript, Vite, Tailwind CSS, TanStack Query, Recharts, Socket.IO Client | Developer dashboard, project/API-key management, incident UI, Knowledge Base                 |
| **Core Backend**      | `backend/`           | Node.js, Express, TypeScript, Prisma, PostgreSQL, Socket.IO, Zod                  | Modular monolith owning auth, multi-tenancy, ingestion, metrics, health checks, alerts, and incidents |
| **Node.js SDK**       | `sdk/node/`          | TypeScript (`pulseops-node`)                                                       | Express middleware that captures sanitized HTTP telemetry and sends it asynchronously                 |
| **AI Service**        | `ai-service/`        | Python, FastAPI, Pydantic, ONNX Runtime, Qdrant                                     | Runs workspace-scoped document chunking and semantic retrieval              |
| **Demo Customer App** | `demo-customer-app/` | Node.js, Express, TypeScript                                                      | External sample backend used to generate real telemetry end-to-end                                    |

> **Current Status:** The monorepo foundation, environment validation, Prisma connection, and `/api/v1/health` (backend) + `/health` (AI service) endpoints are initialized. Feature modules are being built incrementally by milestone.

## 3. High-Level Architecture

```mermaid
flowchart TB
    subgraph CustomerApp["Customer Backend (Express)"]
        Routes["API Routes"]
        SDK["pulseops-node"]
        Routes --> SDK
    end

    subgraph Frontend["Frontend (React + Vite)"]
        UI["Dashboard / Incidents / KB / AI"]
    end

    subgraph CoreBackend["Core Backend (Node.js Modular Monolith)"]
        Auth["Auth & Workspaces"]
        Ingest["Telemetry Ingestion"]
        Metrics["Metrics & Monitoring"]
        Health["Health Check Runner"]
        Alerts["Alerts & Incidents"]
        AIProxy["AI Orchestration"]
    end

    subgraph AIService["AI Service (Python + FastAPI)"]
        Agent["Gemini Investigation Agent"]
        RAG["RAG Pipeline"]
    end

    subgraph Data["Data Stores"]
        PG[("PostgreSQL (Prisma)")]
        Qdrant[("Qdrant (Planned)")]
    end

    SDK -- "Async POST /api/v1/events (Project API Key)" --> Ingest
    UI -- "REST + Socket.IO (JWT)" --> CoreBackend
    CoreBackend --> PG
    Health -- "Periodic HTTP GET" --> CustomerApp
    AIProxy -- "Internal HTTP (Service Secret)" --> AIService
    Agent -- "Authorized Read-Only Tool Calls" --> CoreBackend
    RAG --> Qdrant
```

## 4. Core Backend Module Boundaries

Business modules live under `backend/src/modules/` and follow a consistent layered structure:

- `*.routes.ts` — Express route definitions and middleware binding
- `*.controller.ts` — Request parsing and standardized HTTP responses
- `*.service.ts` — Domain logic and cross-module coordination
- `*.repository.ts` — Prisma database queries (tenant-scoped)
- `*.validation.ts` — Zod schemas for input validation
- `*.types.ts` — Module-specific TypeScript interfaces

## 5. Multi-Tenancy & Security Model

- **Workspace Isolation:** Every project, API key, telemetry event, health check, alert rule, incident, knowledge document, and AI investigation belongs to a `Workspace`.
- **Backend Enforcement:** Authorization is always enforced in backend middleware and repository queries—never trusted from frontend state.
- **API Key Hygiene:** Project API keys are hashed before storage (`SHA-256`), shown in plaintext only once upon creation/rotation, and support instant revocation.
- **SDK Privacy by Default:** The SDK never collects passwords, `Authorization` headers, cookies, API secrets, or request/response bodies by default.
- **AI Guardrails:** The Gemini agent only has read-only tools scoped to the authorized workspace and must separate confirmed telemetry facts from hypotheses.

## Product data paths

```mermaid
flowchart LR
  Browser -->|HTTPS and Socket.IO| API[Express]
  SDK -->|Environment key| API
  API --> PG[(PostgreSQL)]
  API <--> Redis
  Redis <--> Workers[BullMQ workers]
  Workers <--> PG
  Workers --> SMTP
  Workers -. gated probes .-> Targets[Public HTTP targets]
  API --> Storage[Private S3 or local development files]
  Workers --> Storage
  API --> Python[Private FastAPI]
  Workers --> Python
  Python --> Qdrant
  Python -. approved opt-in .-> Gemini
```

The React shell keeps project sections on their existing routes with fragment links. Route-level loading defers charts and incident screens. The authorized overview uses one browser request per scope. PostgreSQL aggregates individual durations and counts HTTP 5xx over total requests in the selected window. Percentiles use percentile_cont over raw samples. Uptime counts successful observations over eligible probes excluding blocked checks. Missing observations remain unknown. Alert and incident counts are current, notifications are member-specific, and token budgets remain workspace-wide.
