# Phase 9 deployment requirements

Local rehearsal passed. No production resources have been provisioned. [Deployment procedure](deployment.md) · [Runbook and scan blockers](operations.md) · [Cost approval](hosting.md).

- [x] Inventory the [local findings](image-findings.md), rebuild and rescan all seven images.
- [ ] Clear 88 high and 3 critical local matches and pass the target architecture scan.
- [ ] Keep uptime disabled until the [independent egress test](security.md#scheduled-probe-isolation-experiment) passes with selective Internet access.
- [ ] Approve a provider, monthly cap, staging lifetime, DNS, private storage and firewall.
- [ ] Verify protected GitHub Environments, direct migration, backups, restore and rollback.
- [ ] Run staging browser and external SDK checks. Record image IDs and authorized provider outcomes.
- [ ] Request separate approval for production. Repeat the smoke checks and revoke temporary keys.
- [ ] Only after verification propose a develop-to-main PR. Merge, release and publication require approval.

Treat each item as a preflight check. The environment examples under frontend, backend and ai-service list tuning options and defaults. Never copy local passwords, fixtures or test flags into production.

| Component | Deployment inputs and checks |
| --- | --- |
| React | Serve frontend/dist over HTTPS with history fallback. Build VITE_API_URL with /api/v1. Only public configuration belongs in Vite. Test deep links, cookie flows, keyboard navigation and mobile navigation on the final domain. |
| Express and Socket.IO | Run npm run start:backend after building. Set NODE_ENV=production, PORT, JWT_SECRET, FRONTEND_URL, CORS_ORIGIN, secure refresh cookies, correct SameSite and exact TRUST_PROXY hops. Support WebSocket upgrades and affinity for polling. Probe /api/v1/health/live and /api/v1/health/ready. Monitor worker lag separately. |
| Workers | Run npm run start:worker independently with the API's database, queue, knowledge, mail and AI settings. Check scheduler switches, heartbeat, diagnostics, retries and shutdown grace. Drain old BullMQ workers before queue upgrades and rehearse rollback. |
| PostgreSQL 16 | Private encrypted DATABASE_URL, least privilege runtime and separate migrator. Size connections across replicas. Back up before running prisma migrate deploy once per release. Validate drift, test restoration and roll forward incompatible changes. Define retention, point-in-time recovery and recovery objectives. |
| Redis | Private authenticated REDIS_URL using TLS, unique QUEUE_NAMESPACE per stage, persistence and no eviction. Budget memory for queues, rate limits, sockets and retries. Monitor oldest job and memory pressure. |
| Knowledge processor | Private FastAPI with Python 3.14, runtime requirements.txt, pinned model cache in MODEL_DIR and matching KNOWLEDGE_SECRET. Point KNOWLEDGE_URL at it. Check /live and /ready. Budget CPU and memory per ONNX process and isolate document extraction. |
| Qdrant and files | Protect QDRANT_URL with network policy and QDRANT_KEY. Use distinct COLLECTION_PREFIX, persistent disks and snapshots. The release uses a private S3 bucket. Local files remain available in development. Back up documents with metadata and rehearse reindexing. |
| SMTP | Set SMTP_HOST, SMTP_PORT, SMTP_FROM and paired SMTP_USER / SMTP_PASSWORD where required. Require TLS, verify sender domain, SPF/DKIM/DMARC, bounces and suppression policy. Check delivery in staging with approved addresses. |
| OAuth | Register both HTTPS API callbacks ending in /api/v1/auth/google/callback and /api/v1/auth/google/link/callback. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL and GOOGLE_LINK_CALLBACK_URL. Verify interactive consent and revocation before enabling. |
| SDK | Local archive only. Review npm ownership, contents, versioning, provenance, support and rollback before separate publication approval. |

## Release gates

- Expose only HTTPS ingress. Restrict internal services and metrics, rotate secrets in a secret manager, redact logs and isolate environments. Enforce egress controls for probes at the network boundary including IPv6, private networks, cloud metadata and DNS rebinding. Retain application address validation and redirect restrictions.
- Test tenant separation, session revocation, mail retry and duplicate handling, queue failure recovery, backup restoration and incident response. Establish alerting for failed deliveries, oldest pending jobs, processing failures and provider limits. Establish delivery-record retention and purge policy.
- Profile representative ingestion, percentile sorts, worker concurrency, Redis growth, model memory, disk growth and query latency before sizing. Local timings give no capacity guarantee. Budget for compute, persistent databases, backups, traffic, logs, SMTP, domain, SDK hosting and optional model tokens. No pricing assumption is built in.
- Keep AI_INVESTIGATION_ENABLED=false until data handling and paid usage are explicitly approved. Configure AI_PROVIDER=gemini and GEMINI_MODEL in FastAPI, supply GEMINI_API_KEY only there, then opt in on API, worker and Python. Restart and verify model access with one bounded synthetic manual investigation. Inspect citations, unsupported claims, uncertainty, latency and provider usage. Require human review before expanding. Automatic runs require separate severity selection. No live verification has occurred.
- Re-run npm ci, Prisma generation, npm run verify, Python checks and dependency audits for the release SHA. Resolve exploitable high or critical findings before release. Verify production rollback without resetting data.

## Dependency review

The previous six npm findings included inherited warnings. Prisma 6.19.3 and its config pinned deepmerge-ts 7.1.5 (recursive merge exhaustion) in trusted tooling. Override to 8.0.3 and Effect 3.22.1 (template regex issue). npm ls can flag both against the upstream exact pins. Keep the tested lockfile, verify generation and migrations on upgrades, and retire overrides when upstream permits. Zod 3.25 oversized array validation affected request processing. Use 4.6.7 and retain prechecks and body limits. BullMQ 5.81.6 inherited cron-parser 4.9 expansion risk. Schedules come from due rows without customer cron. BullMQ 6.9.4 and cron-parser 5.11 replace them. Additional audit updates address ws frame processing, js-yaml resource use and minimatch tooling. Review deprecated Recharts 2 and ESLint 9 before future major upgrades.

Both npm audits and the pinned Python runtime audit returned zero findings locally. The test requirements include Pillow 13.0.0 through ReportLab for generating synthetic PDFs. pip-audit reports CVE-2026-137940 without a listed fix. Keep TIFF input out of this test toolchain, exclude test requirements from runtime and retest when patched.
