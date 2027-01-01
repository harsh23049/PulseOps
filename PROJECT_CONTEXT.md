# PROJECT_CONTEXT.md

Comprehensive handoff context for **PulseOps** (migrated from Antigravity to OpenAI Codex).

## Phase 9 · Hosting decision pending

January 1 continuation on develop. Local ARM64 rehearsal passed with seven rebuilt release images. [Trivy review](docs/image-findings.md) reduced 151 high and 5 critical matches to 88 high and 3 critical across 20 CVEs. The release gate remains closed. PostgreSQL and Redis now start under their service accounts, Qdrant has no web dashboard, the processor omits SQLite and packaging tools and the proxy uses a patched Go build. The fixture creates its bucket before worker startup and checks maintenance after restart. Disposable networks are released without deleting volumes. [Resource samples](docs/deployment.md#continuation-measurements) were 758 → 569 MiB excluding local storage. The no-network control permits local loopback. Production probes stay locked.

Verification included all 255 tests, distributed failover and private object recovery. Both local databases retain 13 applied migrations. Runtime package audits were clean. Test-only Pillow 13.0.0 remains flagged for CVE-2026-137940 with no listed fix. Prefer a supervised local screen share. Oracle A1 requires ARM64 release support and capacity confirmation. No provider account, funding, staging or production is approved.

## Phase 9 · Local deployment preparation

[Deployment](docs/deployment.md), [operations](docs/operations.md) and [cost approval](docs/hosting.md) describe the release candidate. Production-mode Docker passed the isolated HTTPS rehearsal, SDK tarball test, alert and incident lifecycle, object store outage, reindex, deletion, Redis restart and fresh schema verification. A separate Compose project recovered the synthetic dataset and reconstructed vectors. No public resources were provisioned.

Local verification passed 255 tests (10 SDK, 189 backend, 16 Playwright, 40 Python). All workspace builds and typechecks, ESLint, Ruff checks, Prisma validation and migration drift checks passed. No new schema migration. Dependency audits are clean for runtime application packages. Trivy still reports high and critical image findings. Deployment remains blocked on image triage, probe isolation, provider approval and credentials. Real SMTP delivery, interactive Google consent and Gemini verification remain outstanding.

## Phase 8 · Product and release preparation

The [walkthrough](docs/product.md) covers the public landing page, account and workspace setup, SDK, demo service and incident workflow. The React shell shares workspace context and keeps existing deep links. Workspace overview loads authorized PostgreSQL metrics through one bounded endpoint. SMTP is optional and handled by BullMQ. See [account policy](docs/security.md), [investigation ledger](docs/architecture/investigations.md) and [deployment gates](docs/release.md).

The product audit identified fragmented navigation, unclear local SDK distribution, missing workspace totals, inaccurate success labeling, gaps in recovery and team delivery, an oversized entry bundle and no workspace token reservation. The upgrade also exposed Zod defaults overwriting omitted alert and check settings. Separate patch validators now protect edits.

Local verification passed 249 tests, up from 238 (10 SDK, 187 backend, 16 browser and 36 Python). All four builds and typechecks, ESLint, Ruff lint and format checks passed. Two axe samples returned no violations. The local SMTP and persisted-role flow and the compiled SDK operational flow ran in separate isolated browser suites. Real MiniLM Recall@3 and MRR@3 were both 0.80. The test-provider investigation saved seven evidence items in 4,159 ms. Ten deterministic evaluation cases matched expected outcomes. See [measured frontend and overview performance](docs/architecture/performance.md#phase-8-browser-sample).

Prisma validation succeeded and both local databases have 13 migrations with no drift. npm audits returned zero findings. Test-only Pillow remains flagged and npm ls flags Prisma's exact transitive pins against overrides. The dark palette is retained. Live Gemini, interactive Google consent, external SMTP, production capacity, publication and deployment remain unverified. The following phase entries are historical snapshots.

## Delivery Phase 7 — AI-powered incident investigation

The [investigation workflow](docs/architecture/investigations.md) is advisory and defaults off. Express derives scope and snapshots authenticated evidence. BullMQ reconciles durable jobs. FastAPI uses the official Google GenAI SDK and an explicit response schema. The React incident panel supports citations, review and history. Migration 12 is current on both local databases. No live Gemini key was available. Real model behavior and cost remain unverified.

Local verification passed 238 tests (10 SDK, 177 backend, 15 browser and 36 Python), up from 212. All four builds and typechecks, ESLint and both Ruff checks passed. Real MiniLM retrieval scored 0.80 for Recall@3 and MRR@3. The browser investigation saved seven evidence items and completed in 4101 ms including a simulated transient provider failure. The deterministic evaluation measures contracts only.

The production dependency audit moved from seven high and three moderate findings to four high and two moderate. engine.io-client and ws were updated, with compatible overrides for Effect and semver. Prisma tooling still pins deepmerge-ts 7 for trusted configuration. BullMQ uses cron-parser internally but PulseOps exposes no cron expressions. Zod 3 remains in both apps. Explicit pre-validation bounds protect telemetry and settings arrays. Review major migrations before deployment. See [assessment](docs/architecture/investigations.md).

## Delivery Phase 6 — Knowledge base and RAG infrastructure

React, Express and BullMQ now support scoped document upload, status, previews, reindexing, archival and semantic search. FastAPI processes text, Markdown and text PDFs with local all-MiniLM-L6-v2 and Qdrant. Knowledge processing needs a private shared volume, the same KNOWLEDGE_SECRET on the three server processes, and cached model files. See [setup](README.md), [API](docs/api/knowledge.md) and [security, recovery and evaluation](docs/architecture/knowledge-base.md).

The real-model engineering evaluation achieved 0.80 Recall@3 and 0.80 MRR@3 on five positive queries. The connection-pool paraphrase missed. The real Playwright flow covers a stopped worker pool, Qdrant outage, cross-scope filtering, escaped malicious text, reindex, failed PDF retry and archival. Phase 7 investigation, LLM safeguards and production operations are pending.

Local verification passed 195 npm tests (10 SDK, 170 backend and 15 Playwright) and 17 Python tests, up from 183 automated tests in Phase 5. All four builds and typechecks passed, as did ESLint and Ruff lint and format checks. Both pulseops and pulseops_test have 11 migrations applied. After the browser run, all six test documents were archived with no chunks, unfinished jobs or test collections remaining.

## Delivery Phase 5 — Redis, BullMQ and scalability

The modular backend now runs as API and worker processes. PostgreSQL remains authoritative. Redis 7.4.7 coordinates rate limits, OAuth one-time grants, Socket.IO and four BullMQ queues. Workers rediscover due rules, checks and pending notifications. Migration 10 adds the notification dispatch flag and indexes. Retention defaults off and dry run defaults on. See [startup](infrastructure/README.md), [contracts and recovery](docs/architecture/distributed-workers.md) and [measurements](docs/architecture/performance.md).

Local verification passed 183 tests (10 SDK, 158 backend and 15 Playwright), four builds and four typechecks with clean ESLint. The isolated two-API, two-worker run exercised the demo SDK, PostgreSQL-backed alerts and incidents, remote socket notifications, HTTP checks, worker interruption, Redis loss and reconnection, clean restart, OAuth replay, shared 429 limits and logout across APIs. Lost queue acknowledgements and stalled locks have separate integration coverage. These checks use synthetic data and local fixtures. Live Google consent, managed Redis failover, production load, network egress policy and deployment remain unverified. Phase 6 is knowledge base and RAG.

## Delivery Phase 4 — Scheduled Health Checks and Uptime Monitoring

The modular backend runs environment-scoped GET and HEAD checks through a PostgreSQL lease scheduler and a DNS-pinned direct HTTP client. Confirmed downtime and recovery share the incident workflow and durable notifications. The React project view includes check management, recent observations, latency charts, observed availability, coverage and incident links. See the [health check API](docs/api/health-checks.md) and [uptime architecture](docs/architecture/uptime-monitoring.md).

Local `npm run verify` passed 175 tests (10 SDK, 151 backend and 14 Playwright), up from 111. All four builds and typechecks passed with clean ESLint. Both databases have nine migrations. The controlled HTTP fixture exercised 200, 503 and timeout behavior, manual resolution and a second suppressed breach. Tests use pulseops_test and the fixture entry point is outside the production build. Production still requires network egress enforcement, capacity planning, retention and frontend bundle optimization. Phase 5 covers Redis, BullMQ and scalability.

## Delivery Phase 3 — Incident Management

The backend commits confirmed alert transitions, incident state, timeline and inbox together. Recovery and manual resolution are independent. React supports filtered incidents, evidence, assignment, severity, acknowledgement, comments and owner resolution. See [processing and historical policy](docs/architecture/incident-management.md) and [API and RBAC](docs/api/incidents.md). Scheduled checks followed in Phase 4. Socket delivery remains local to one process.

Local `npm run verify` passed 111 tests (10 SDK, 87 backend, 14 Playwright), up from 97. Four builds and typechecks passed with clean ESLint. Vite still warns about the large application chunk. Prisma validated and all eight migrations were current on both databases. The compiled demo produced BREACH, RECOVERY and a suppressed BREACH. PostgreSQL confirmed two incidents, four inbox entries, one comment and revoked test keys. The browser test limits permissions in a separate UI assertion. Backend integration tests use real roles.

## Delivery Phase 2 — Alert Rules and Detection Engine

Environment-scoped [rules and history](docs/api/alerts.md) now run in the modular backend. Owners and admins manage rules, members can read them. The project view follows the selected environment. The [engine](docs/architecture/alert-engine.md) shares monitoring aggregates and persists versioned evaluations and durable transition events in PostgreSQL. Active breaches survive missing data. Cooldown marks notification eligibility without losing transitions.

Local npm run verify passed 97 tests (10 SDK, 73 backend and 14 Playwright). The browser test uses the compiled demo and a rotated temporary key for normal, firing, sustained firing, recovery and a new breach. Database inspection confirmed BREACH, RECOVERY, BREACH with the second breach notification suppressed, and both test keys revoked. Phase 3 subsequently added the in-app incident consumer.

## Delivery Phase 1 — Core Hardening

The modular monolith, environment-scoped credentials and v1 schema are unchanged. All six migrations remain applicable. The SDK now sends completed responses only, masks resolved paths, restricts error metadata and serializes delivery with a bounded replay slot and shutdown deadline. See `docs/sdk/nodejs-sdk.md` for counter semantics. Monitoring uses inclusive bounds with a shared end time per call.

Process liveness is `GET /api/v1/health/live`. Readiness is `GET /api/v1/health/ready` or the existing `/api/v1/health`, returning 503 on database failure. Socket.IO requires an expiring JWT with a live session family. Sockets expire and disconnect on revocation. The client reconnects on token change. HTTP JWT semantics are unchanged. Axios snapshots a per-tab refresh counter before dispatch so a delayed 401 reuses a completed rotation. Playwright verifies simultaneous and delayed responses with exactly one refresh in each case.

Project views discard key disclosures across environment and route changes, keep raw keys out of mutation results and retain drafts across environment switches. Monitoring polls visible tabs every 30 seconds by default. Set `VITE_MONITORING_REFRESH_MS=0` for manual only.

Local verification via `npm run verify` covers lint, four builds, typechecks and 77 tests (10 SDK, 53 backend, 14 Playwright), including a real SDK upload rendered by the dashboard. The CI workflow provisions isolated PostgreSQL 16 and uses placeholder OAuth credentials. Local results do not establish hosted CI status.

Remaining limits include in-memory delivery, local socket invalidation, merged router mount labels, unbounded database retention, manual Google linking UI work and the large frontend bundle. Phase 2 followed this baseline.

## Delivery Phase 0 verification — 2026-12-27

The React dashboard queries an Express modular monolith backed by Prisma and PostgreSQL. Socket.IO pushes notifications. Monitoring uses HTTP queries with manual refresh. The standalone Express SDK posts batches directly to the backend. FastAPI currently serves only health checks.

- Node 26.3.0, npm 11.16.0, Python 3.14.6 and Docker CLI 29.9.3. npm dependency listing and pip check passed.
- PostgreSQL 16 healthy. Verified current_database() for pulseops and pulseops_test independently. Both migration histories current. All workflow writes used pulseops_test.
- Builds and typechecks passed for all four npm workspaces. ESLint clean. Vitest passed 49 backend and 3 SDK tests. Chrome Playwright passed 14 tests including monitoring and invitation notifications. Zero failures.
- Registered and logged in, checked owner membership, created a project with three environments and issued a development key. Real demo SDK requests persisted one normalized 200 and one 500. Health was excluded. Replaying one event inserted zero rows. Overview returned two requests and 50% errors. Smoke key revoked.
- Express development and test health checks reported connected. FastAPI health passed. Configured Google login returned a 302 to accounts.google.com with S256 and a state cookie. Automated provider tests do not establish live consent or token exchange. Interactive Google login remains unverified.
- At baseline the next step was delivery Phase 1 Core Hardening, followed by alerts and incidents, uptime checks, runbooks, AI investigation and deployment. Review SDK fallback path privacy, aborted requests and exhausted retries, socket expiry, future timestamps, stale revealed keys after environment changes and database readiness reporting. Google linking lacks a frontend flow. Retention, deployment automation and production scaling remain open.

## 1. Original Project Vision & Objectives

PulseOps is a developer-focused, multi-tenant SaaS platform combining **API monitoring**, **incident management**, and an **AI investigation assistant**:

1. Developers register/sign in, create workspaces and projects, and generate environment-scoped API keys (`DEVELOPMENT`, `STAGING`, `PRODUCTION`).
2. Customer Node.js/Express applications install `pulseops-node` and stream sanitized HTTP telemetry asynchronously without blocking or crashing the host app.
3. PulseOps ingests, deduplicates, and aggregates telemetry into real metrics (request volume, 5xx error rate, avg/p50/p95/p99 latency, endpoint performance, recent errors).
4. Teams configure scheduled health checks and investigate incidents. Optional investigations use Python, Gemini and Qdrant to analyze bounded telemetry and runbook evidence.

## 2. Current Implementation Status

### Implemented

- **Monorepo & Infrastructure:** Root npm workspaces, ESLint/Prettier, Docker Compose PostgreSQL 16 (`pulseops` dev DB + `pulseops_test` test DB), and `ai-service` FastAPI `/health` scaffold.
- **Authentication & Sessions (`backend/src/modules/auth/`, `frontend/src/modules/auth/`):**
  - Email/password register/login (`bcryptjs`), `HS256` short-lived JWT access tokens (with `sid` bound to `sessionFamilyId`), opaque SHA-256-hashed refresh tokens in `HttpOnly` cookies, atomic refresh-token rotation, `rotatedAt`-based reuse detection revoking only the affected `sessionFamilyId`, `logout` and `logout-all`, CSRF `Origin`/`Referer` validation, and `express-rate-limit` on auth endpoints.
  - Google OAuth 2.0 Authorization Code Flow with PKCE (`S256`), `HttpOnly` state cookie, `google-auth-library` ID token verification, and safe account-linking policy (existing OAuth -> login; new verified Google email -> create user; existing email without OAuth link -> require authenticated linking flow).
  - Frontend in-memory access token storage, Axios 401 refresh interceptor, Web Locks + `BroadcastChannel` cross-tab refresh/logout coordination (`frontend/src/lib/authRefreshCoordinator.ts`).
- **Workspace RBAC, Invitations & Notifications (`backend/src/modules/workspaces/`, `notifications/`):**
  - Roles `OWNER`, `ADMIN`, `MEMBER` with centralized `workspaces.rbac.ts` permission matrix and `authorizeWorkspace` middleware.
  - Atomic workspace creation, slug normalization, sole-owner protection, transactional ownership transfer, workspace archiving.
  - Email-based invitations with SHA-256 token hashes, pending invitation association on verified signup/login, persistent `Notification` records, accept/decline transactions, and Socket.IO real-time `notification:created` delivery.
  - Socket.IO server (`backend/src/sockets/index.ts`) authenticates via JWT, assigns server-controlled `user:${userId}` and `session:${sessionFamilyId}` rooms, and disconnects revoked sockets on `logout`, `logout-all`, and refresh-token reuse detection. Frontend `useNotificationSocket.ts` subscribes to `subscribeAccessTokenChange` to rotate `socket.auth.token`.
- **Projects, Environments & API Keys (`backend/src/modules/projects/`, `api-keys/`):**
  - Auto-creates `DEVELOPMENT`, `STAGING`, `PRODUCTION` environments per project; supports `po_live_...` API keys (SHA-256 hashed, shown once at creation, rotatable, revocable, optional expiry).
- **Node.js SDK (`sdk/node/` -> `pulseops-node`):**
  - `PulseOps` class (`middleware()`, `errorMiddleware()`, `ignoreRequest()`, `flush()`, `close()`, `getStats()`), route normalization, secret redaction, route exclusions, bounded in-memory buffer, and bounded retry with exponential backoff + jitter.
- **Telemetry Ingestion & Monitoring (`backend/src/modules/telemetry/`, `monitoring/`, `frontend/src/modules/monitoring/`):**
  - `POST /api/v1/telemetry/ingest` (API-key auth via `authenticateApiKey`, `256kb` limit, rate limiter, Zod validation, `skipDuplicates: true` bulk insert).
  - `GET .../monitoring/overview`, `.../endpoints`, `.../errors` using PostgreSQL `AVG` and `PERCENTILE_CONT` over raw observations.
  - `ProjectMonitoringSection.tsx` embedded in `ProjectDetailPage.tsx` with Recharts volume chart, KPI cards, endpoint table, recent errors, environment/time-range filters, and loading/empty/error+retry states.
- **Demo Customer App (`demo-customer-app/`):**
  - Express app wired with `pulseops-node`, `/health` (excluded), `/api/users`, `/api/users/:id`, `/api/orders`, `/api/slow`, `/api/error` (500).

### Scaffolded / Planned (Not Yet Implemented)

- Live provider validation, production sizing and deployment remain pending.

## 3. Key Architectural Decisions & Reasoning

1. **Environment-level API keys (`ProjectEnvironment -> ProjectApiKey`):** Telemetry and keys belong to a specific environment (`DEVELOPMENT` / `STAGING` / `PRODUCTION`) rather than a single enum on `Project`, preventing staging/dev traffic from polluting production metrics.
2. **Soft-archiving (`archivedAt`) on `Workspace` and `Project`:** Preserves historical telemetry and incident records instead of cascading deletes, while `verifyProjectApiKey` and `authorizeWorkspace` block archived tenants.
3. **All-or-nothing batch validation + `skipDuplicates`:** Invalid batches return `400` so malformed telemetry never silently succeeds; duplicate `eventId`s within an environment are safely ignored via `@@unique([environmentId, eventId])`.
4. **Error classification policy:** HTTP `500..599` status codes are classified as server errors (`failedRequests`).
5. **SQL percentile aggregation:** Latency averages and `p50`/`p95`/`p99` are computed directly in PostgreSQL (`AVG`, `PERCENTILE_CONT`) from raw `telemetry_events` rows rather than averaging pre-aggregated averages.

## 4. Database Design (`backend/prisma/schema.prisma`)

Applied migrations (11 total, synced on `pulseops` and `pulseops_test`):

1. `20261207085557_init_core_tenant_and_environment_api_keys`: `User`, `Workspace`, `WorkspaceMember`, `Project`, `ProjectEnvironment`, `ProjectApiKey`.
2. `20261207110106_add_auth_oauth_and_sessions`: `OAuthAccount`, `UserSession`, nullable `User.passwordHash`.
3. `20261207135857_add_user_session_rotated_at`: `UserSession.rotatedAt` + safe backfill.
4. `20261208162627_add_workspace_invitations`: `WorkspaceInvitation`.
5. `20261209145255_add_notifications_and_invitation_status`: `Notification`, `InvitationStatus`, `NotificationType`.
6. `20261209175900_add_telemetry_events`: `TelemetryEvent` with `@@unique([environmentId, eventId])` and 5 query indexes.

7. `20261227112624_environment_alerts` adds AlertRule, AlertEvaluation and AlertEvent.
8. `20261227120000_incident_lifecycle` adds Incident, IncidentEvent, IncidentComment and notification links.
9. `20261227133000_health_checks` adds HealthCheck, HealthCheckResult and constrained incident source and evidence links.

10. `20261228095726_distributed_dispatch_retention` adds the notification dispatch flag and retention indexes.
11. `20261228102700_knowledge` adds scoped documents, versions, chunks and processing jobs.

## 5. Important Files & Responsibilities

- `backend/src/app.ts` & `backend/src/server.ts`: Express app factory, HTTP + Socket.IO initialization.
- `backend/src/config/env.ts`: Zod-validated environment configuration.
- `backend/src/middleware/`: `authenticate.ts` (JWT), `authenticateApiKey.ts` (`po_live_` keys), `authorizeWorkspace.ts` (RBAC), `csrfOrigin.ts`, `rateLimiters.ts`, `errorHandler.ts`.
- `backend/src/sockets/index.ts`: Socket.IO auth, `user:` / `session:` rooms, `emitNotificationToUser`, `disconnectSessionSockets`, `disconnectUserSockets`.
- `frontend/src/lib/axios.ts` & `authRefreshCoordinator.ts`: In-memory JWT, 401 refresh queue, Web Locks + `BroadcastChannel`, `subscribeAccessTokenChange`.
- `docs/api/telemetry-contract.md` & `docs/sdk/nodejs-sdk.md`: Shared v1 telemetry schema and SDK guide.

## 6. Previous Problems Solved & Known Technical Debt

- **Resolved:** Isolated Vitest DB (`pulseops_test` guard), `rotatedAt` vs `lastUsedAt` ambiguity, cross-tab refresh race in `auth.spec.ts`, Socket.IO token rotation on silent refresh, and TanStack Query retry delay masking `Retry` button in E2E tests (`retry: false` on `overviewQuery`).
- **Known Limitations / Technical Debt:**
  - Phase 0 removed unused handler arguments in the SDK error fixture. ESLint then reported zero warnings.
  - Redis availability is required for rate-limited writes and OAuth.
  - SDK telemetry buffer is in-memory (lost on `SIGKILL`).
  - Operators must review cleanup capacity before enabling retention.
  - No automated email delivery provider is wired for workspace invitations (in-app notifications handle existing and newly verified users).
  - Frontend bundle chunk (`index-*.js` ~973 kB due to Recharts) triggers Vite's >500 kB chunk warning; code-splitting is deferred.

## 7. Unresolved Questions

- Production retention targets, worker sizing and Redis failover objectives.
- Choice of email provider (e.g., Resend / SMTP / SES) for external invitation and alert emails.
