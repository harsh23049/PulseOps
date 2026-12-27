# ROADMAP.md

Development roadmap for **PulseOps**, tracking completed milestones and upcoming phases.

## Delivery sequence

1. **Phase 0 — Baseline verification (2026-12-27).** All four workspace builds and typechecks passed. ESLint clean after removing unused SDK test parameters. SDK 3/3, backend 49/49 and Playwright 14/14 passed. Six migrations current on both databases. The Express demo sent real SDK traffic to the Express modular monolith and PostgreSQL test database. Replay deduplication and monitoring totals matched. React dashboard and Socket.IO notification workflows passed. Standalone FastAPI health passed. Google redirect verified, interactive consent and exchange outstanding.
2. **Phase 1 — Core Hardening (completed).** Completed-response telemetry, conservative SDK sanitization, bounded replay and close, monitoring window bounds, database readiness, session-bound sockets, safer key disclosure, visible-tab polling and initial CI. Local suites passed 10 SDK, 53 backend and 14 browser tests. No schema changes.
3. **Phase 2 — Alert Rules and Detection Engine (completed).** Environment-scoped configuration, six metrics, persisted schedules, breach and recovery streaks, cooldown flags and history UI. See [design and verification](docs/architecture/alert-engine.md).
4. **Phase 3 — Incident Management (next).** Consume durable events by ID with tenant isolation. Define incident creation, acknowledgement, resolution, comments and timeline semantics separately.
5. **Later work.** External uptime checks, knowledge base and investigation tools. Distributed coordination remains deferred to Phase 5. Plan retention, Google linking UI, live provider verification, bundle optimization and deployment separately.

## Original development phases

The original numbering below preserves historical references. Use the delivery sequence above for current priorities.

- **Phase 0 — Foundation & Schema:** Monorepo setup, Docker PostgreSQL, Prisma multi-tenant schema. _(Completed)_
- **Phase 1 — Authentication & Sessions:** Email/password auth, refresh-token rotation, reuse detection, CSRF, rate limiting, `pulseops_test` isolation. _(Completed)_
- **Phase 2 — Frontend Auth & Google OAuth:** In-memory JWT, cross-tab refresh coordination, Google OAuth 2.0 + PKCE, Playwright E2E. _(Completed)_
- **Phase 3 — Workspaces, RBAC, Projects & Notifications:** Role permissions (`OWNER`/`ADMIN`/`MEMBER`), environment API keys, invitations, persistent notifications, Socket.IO auth & revocation. _(Completed)_
- **Phase 4 — Node.js SDK & Telemetry Pipeline:** `pulseops-node` SDK, `TelemetryEvent` schema, `POST /api/v1/telemetry/ingest`, SQL monitoring aggregations, Recharts dashboard, `demo-customer-app`. _(Completed)_
- **Phase 5 — Health Checks, Alert Rules & Incident Management:** Scheduled uptime checks, threshold/anomaly alert rules, incident lifecycle (`OPEN` -> `ACKNOWLEDGED` -> `RESOLVED`), comments/timeline, real-time Socket.IO incident updates. _(Pending)_
- **Phase 6 — Knowledge Base (RAG) & AI Investigation Service:** Document upload/chunking, Qdrant vector indexing, FastAPI + Gemini investigation agent with telemetry/runbook tools and guardrails. _(Pending)_
- **Phase 7 — Production Hardening & Deployment:** Redis-backed rate limiting/queues, telemetry retention/TTL cleanup, CI/CD (`.github/workflows/`), bundle code-splitting. _(Pending)_

## Completed Milestones

1. Monorepo & Architecture Audit (`backend`, `frontend`, `sdk/node`, `ai-service`, `demo-customer-app`).
2. Core Multi-Tenant & Environment API Key Prisma Schema (`User`, `Workspace`, `WorkspaceMember`, `Project`, `ProjectEnvironment`, `ProjectApiKey`).
3. Phase 1 Backend Auth + Security Remediations (`pulseops_test` isolation, rate limiters, `rotatedAt`, strict CSRF).
4. Phase 2 Frontend Auth + Google OAuth 2.0 (PKCE, account-linking policy, Playwright E2E).
5. Workspace RBAC, Project/API Key Management, In-App Invitations & Notifications.
6. Socket.IO Auth Lifecycle & Session Revocation (`sid` binding, token rotation sync, integration tests).
7. Node.js SDK (`pulseops-node`) & End-to-End Telemetry Pipeline (commits `4c02b85` through `2aeff47`).

## Remaining Milestones

1. **Incident Management (Backend + Frontend)**
2. **External Health Checks & Background Job Scheduler**
3. **Knowledge Base Runbook Upload & Qdrant RAG Pipeline (`backend` + `ai-service`)**
4. **AI Incident Investigation Assistant (FastAPI + Gemini)**
5. **Production Hardening (Redis, Telemetry Retention Jobs, CI/CD)**

## Acceptance Criteria for Upcoming Features

### Phase 5 (Alerts, Incidents & Health Checks)

- `OWNER`/`ADMIN` can create, update, enable/disable, and delete alert rules scoped to a `ProjectEnvironment`; `MEMBER` has read-only access.
- Threshold breaches create/open an `Incident` without duplicate open incidents for the same rule; `MEMBER` can acknowledge and comment, while `resolve` enforces `workspaces.rbac.ts` permissions.
- Every state change appends an immutable `IncidentTimeline` entry.
- Backend integration tests (`pulseops_test`) and Playwright E2E tests verify RBAC enforcement, tenant isolation, and real UI workflows.

### Phase 6 (Knowledge Base & AI Investigation)

- Teams can upload markdown/text runbooks scoped to a workspace/project; documents are chunked and indexed into Qdrant by `ai-service`.
- Triggering an AI investigation on an incident passes sanitized telemetry summaries, timeline context, and retrieved RAG chunks to Gemini and returns structured root-cause hypotheses and next troubleshooting steps without leaking tenant data across workspaces.
