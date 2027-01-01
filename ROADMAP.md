# ROADMAP.md

Development roadmap for **PulseOps**, tracking completed milestones and upcoming phases.

## Delivery sequence

1. **Phase 0 — Baseline verification (2026-12-27).** All four workspace builds and typechecks passed. ESLint clean after removing unused SDK test parameters. SDK 3/3, backend 49/49 and Playwright 14/14 passed. Six migrations current on both databases. The Express demo sent real SDK traffic to the Express modular monolith and PostgreSQL test database. Replay deduplication and monitoring totals matched. React dashboard and Socket.IO notification workflows passed. Standalone FastAPI health passed. Google redirect verified, interactive consent and exchange outstanding.
2. **Phase 1 — Core Hardening (completed).** Completed-response telemetry, conservative SDK sanitization, bounded replay and close, monitoring window bounds, database readiness, session-bound sockets, safer key disclosure, visible-tab polling and initial CI. Local suites passed 10 SDK, 53 backend and 14 browser tests. No schema changes.
3. **Phase 2 — Alert Rules and Detection Engine (completed).** Environment-scoped configuration, six metrics, persisted schedules, breach and recovery streaks, cooldown flags and history UI. See [design and verification](docs/architecture/alert-engine.md).
4. **Phase 3 — Incident Management (completed).** Transactional breach handling, manual resolution, assignments, investigation notes, timeline, scoped inbox and React workflows. See [incident management](docs/architecture/incident-management.md).
5. **Phase 4 — Scheduled Health Checks and Uptime Monitoring (completed).** [Secure HTTP probes](docs/architecture/uptime-monitoring.md), durable leases, observed availability, typed incident sources and the project uptime panel.
6. **Phase 5 — Redis, BullMQ and Scalability (completed).** [Distributed workers](docs/architecture/distributed-workers.md), expiring OAuth grants, shared quotas, session revocation, durable inbox dispatch and opt-in retention.
7. **Phase 6 — Knowledge base and RAG infrastructure.** [Document lifecycle and semantic retrieval](docs/architecture/knowledge-base.md) delivered.
8. **Phase 7 — AI-powered incident investigation.** [Advisory workflow](docs/architecture/investigations.md) implemented and verified with an isolated provider. Live Gemini verification awaits credentials and usage approval.
9. **Phase 8 — Product completion.** Unified navigation, workspace metrics, SDK onboarding, account security, SMTP delivery, team controls, AI reservations, dependency upgrades and route splitting. See [walkthrough](docs/product.md).
10. **Phase 9 — Local rehearsal verified. Staging and production pending.** Container hardening and [advisory inventory](docs/image-findings.md) complete locally. Clear the remaining 20 distinct CVEs before promotion. Independent selective egress remains unproven. Leave uptime disabled. Prefer supervised local demos until approval. An Oracle A1 choice also requires a native ARM64 release workflow. Review the [hosting checkpoint](docs/hosting.md). Follow the [release checklist](docs/release.md). Verify shared storage, network isolation, capacity, retention and recovery, OAuth, mail delivery and live provider behavior. SDK publication and infrastructure provisioning require separate approval.

## Original development phases

The original numbering below preserves historical references. Use the delivery sequence above for current priorities.

- **Phase 0 — Foundation & Schema:** Monorepo setup, Docker PostgreSQL, Prisma multi-tenant schema. _(Completed)_
- **Phase 1 — Authentication & Sessions:** Email/password auth, refresh-token rotation, reuse detection, CSRF, rate limiting, `pulseops_test` isolation. _(Completed)_
- **Phase 2 — Frontend Auth & Google OAuth:** In-memory JWT, cross-tab refresh coordination, Google OAuth 2.0 + PKCE, Playwright E2E. _(Completed)_
- **Phase 3 — Workspaces, RBAC, Projects & Notifications:** Role permissions (`OWNER`/`ADMIN`/`MEMBER`), environment API keys, invitations, persistent notifications, Socket.IO auth & revocation. _(Completed)_
- **Phase 4 — Node.js SDK & Telemetry Pipeline:** `pulseops-node` SDK, `TelemetryEvent` schema, `POST /api/v1/telemetry/ingest`, SQL monitoring aggregations, Recharts dashboard, `demo-customer-app`. _(Completed)_
- **Phase 5 — Health Checks, Alert Rules & Incident Management:** Scheduled uptime checks, threshold/anomaly alert rules, incident lifecycle (`OPEN` -> `ACKNOWLEDGED` -> `RESOLVED`), comments/timeline, real-time Socket.IO incident updates. _(Threshold rules, incidents and scheduled uptime checks delivered. Anomaly detection remains deferred.)_
- **Phase 6 — Knowledge Base (RAG) & AI Investigation Service:** Document upload/chunking, Qdrant vector indexing, FastAPI + Gemini investigation agent with telemetry/runbook tools and guardrails. _(Pending)_
- **Phase 7 — Production Hardening & Deployment:** Capacity planning, retention tuning, deployment automation (`.github/workflows/`), bundle code-splitting. _(Pending)_

## Completed Milestones

1. Monorepo & Architecture Audit (`backend`, `frontend`, `sdk/node`, `ai-service`, `demo-customer-app`).
2. Core Multi-Tenant & Environment API Key Prisma Schema (`User`, `Workspace`, `WorkspaceMember`, `Project`, `ProjectEnvironment`, `ProjectApiKey`).
3. Phase 1 Backend Auth + Security Remediations (`pulseops_test` isolation, rate limiters, `rotatedAt`, strict CSRF).
4. Phase 2 Frontend Auth + Google OAuth 2.0 (PKCE, account-linking policy, Playwright E2E).
5. Workspace RBAC, Project/API Key Management, In-App Invitations & Notifications.
6. Socket.IO Auth Lifecycle & Session Revocation (`sid` binding, token rotation sync, integration tests).
7. Node.js SDK (`pulseops-node`) & End-to-End Telemetry Pipeline (commits `4c02b85` through `2aeff47`).
8. Alert Rules and Incident Management (Backend + Frontend).

9. Scheduled HTTP checks, uptime analytics and incident integration.
10. Distributed processing and [retention benchmarks](docs/architecture/performance.md).

11. Workspace, project and environment knowledge ingestion, reindexing and retrieval.

## Remaining Milestones

1. AI incident investigations.
2. Production hardening, egress enforcement and deployment automation.

## Acceptance criteria for upcoming features

### Phase 7 investigations

- Reuse permission-checked evidence retrieval, preserving citations and explicitly handling insufficient evidence.
- Triggering an AI investigation on an incident passes sanitized telemetry summaries, timeline context, and retrieved RAG chunks to Gemini and returns structured root-cause hypotheses and next troubleshooting steps without leaking tenant data across workspaces.
