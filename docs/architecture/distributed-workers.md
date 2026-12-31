# Redis and BullMQ operations

## Process model

The Express and Socket.IO API (`backend/src/server.ts`) and worker (`backend/src/worker.ts`) share the backend package, Prisma schema and domain services. Run at least one worker. The API records configuration and ingests telemetry without starting schedulers. The old scheduler classes remain for regression tests. Deploy the additive migration, drain old scheduler processes, start the new APIs and workers, then check readiness and schedule progress. See [local setup](../../infrastructure/README.md).

PostgreSQL owns users, sessions, access, schedules, measurements, incident state and inboxes. Redis stores disposable scheduling work, operational counters and expiring security grants. Use the same namespace, database, limits and clocks on cooperating instances. Prefixes include QUEUE_NAMESPACE and NODE_ENV even for Pub/Sub, which crosses Redis database numbers.

## Contracts and recovery

`backend/src/jobs/distributed.ts` provides the producer, dispatcher, processor and consumer. BullMQ keys start with `<namespace>:<environment>:jobs`. Each queue accepts its own name and a strict object. No URLs, raw events, workspace roles or secrets travel in jobs.

| Queue | Payload | Job ID | Default parallelism per worker |
| --- | --- | --- | --- |
| alerts | UUID id, integer version, due in epoch milliseconds | id-version-due | 3 |
| checks | UUID id, integer version, due in epoch milliseconds | id-version-due | 6 |
| notifications | inbox UUID id | id | 4 |
| knowledge | processing job UUID id | id | 2 |
| maintenance | integer bucket from epoch divided by period | tick-bucket | 1 |

Each worker scans ordered pages with a fixed cutoff and a timestamp/ID cursor. Discovery never advances a schedule. If Redis fails after configuration commits, or loses a queued job, that row remains due. The next sweep or worker restart reconstructs work. A job finding capacity exhausted or a live lease finishes without a result. Completed schedule and notification jobs disappear immediately so a still-due row can be discovered again. Concurrent scans can enqueue an already completed identity. Each handler must tolerate replay.

Alert evaluation locks the exact PostgreSQL slot and checks the live hierarchy. Check admission verifies ID, due time and version, serializes lease admission and limits active leases across processes to six globally and two per workspace by default. Keep the tenant limit below global capacity. The HTTP client runs outside transactions. A lease expires after the timeout plus ten seconds. A crash can repeat an external request. Only the current lease can commit. Both paths coalesce delays into the latest aligned slot. Infrastructure exceptions and missed slots add no downtime. A database commit followed by a lost acknowledgement leaves a stale job which cannot advance the same slot again.

Default JOB_ATTEMPTS is four with exponential backoff starting at JOB_BACKOFF_MS (1000) and 30% jitter. Invalid payloads fail immediately. Two stalled recoveries are allowed. A failed identity that remains due can begin another bounded cycle after 60 seconds. Inspect repeated failures and fix their cause. Maintenance runs once per interval bucket under normal operation and retries on the next interval after loss. BullMQ trims failed and completed maintenance history by age (24 hours) and count (500 per queue) on subsequent finalizations. Age cleanup is lazy.

## Authentication and delivery

The fixed-window Redis Lua store atomically increments and expires an IP bucket. Keys hash the policy and Express client address. AUTH_LOGIN_RATE_LIMIT and AUTH_REGISTER_RATE_LIMIT default to 10, refresh to 30 and OAuth to 20 in 15 minutes. Ingestion and workspace mutations each have separate 120/minute defaults. This bounds keys to one per active address grouping and policy per window. A flood from many addresses still needs edge protection. Use TRUST_PROXY=false locally or an exact hop count behind a trusted proxy that overwrites forwarded headers. Limit violations return 429 and Retry-After. Redis errors return 503 on guarded operations. Unrelated database reads remain available.

OAuth start records only a random grant ID for ten minutes. The callback validates the signed cookie, flow and state before GETDEL. PKCE remains in place. A lost grant requires restarting OAuth. Redis data loss can reset rate counters. PostgreSQL validates issued session families on HTTP and socket authorization. The official Socket.IO Redis adapter distributes room disconnects on logout, revocation and reuse. Each API rechecks local sockets every five seconds and checks session validity and expiry before delivery. JWT expiration also has a timer.

An incident transaction inserts one notification per eligible recipient and event with dispatchPending set. An API may dispatch immediately after commit. Workers reconcile pending rows each second. Publication sends only a sender and notification ID. Each subscriber reloads the visible row and current sessions, then emits locally to the private user room. The publisher clears the bit after Redis reports a listener. There is no accumulating processed outbox. Invitation pushes are best effort after persistence. Socket events can repeat or be missed, including during reconnect, and publication does not acknowledge client receipt. Refetch the inbox on reconnect. Use sticky sessions for HTTP polling, or WebSocket-only transport through a proxy supporting upgrades.

## Maintenance

Keep RETENTION_ENABLED=false until the operator reviews policy and backups. Enable with RETENTION_DRY_RUN=true first and inspect retention.batch logs. Actual deletion requires explicit false for dry run. Every MAINTENANCE_INTERVAL_SECONDS (3600), take PostgreSQL advisory transaction lock 48051 and select up to RETENTION_BATCH_SIZE (250) rows per table, oldest timestamp then ID, skipping locked rows. Cutoffs are strict and ages have a 31-day floor.

- Telemetry defaults to 45 days, covering the 30-day dashboard. Incident evidence uses immutable measurements and links independent of raw events.
- Evaluations default to 90 days. Keep active evaluations, active rule histories and every alert event source.
- Observations default to 90 days. Keep active check histories, DOWN states, transitions, incident triggers and timeline sources.
- Never prune incident rows, comments, timelines, transition events or inbox records through this job. Protected history may grow indefinitely. Size the batch and period to exceed incoming eligible volume, then monitor oldest eligible age.

## Operations and failures

- API liveness is GET /api/v1/health/live. Readiness at /api/v1/health/ready needs PostgreSQL and Redis. /api/v1/health reports database health and Redis status independently. Customer availability comes only from completed observations.
- Supervise worker process liveness separately. Run `npm run diagnostics` with backend service credentials for dependency checks, worker count, last maintenance timestamp and queue counts. Exit is nonzero without a heartbeat. Workers refresh a 15-second key every five seconds when the database and Redis are available and consumers running. Heartbeats can lag a crash and do not prove individual jobs are progressing. Inspect job.completed, job.failed and worker.stalled logs for retries, delay and duration. Maintenance can complete with retention disabled.
- On Redis loss, restore connectivity, persistence and memory headroom. API coordination fails fast while workers reconnect. Check backlog, overdue schedules, pending notices and heartbeat recovery. Avoid flushing keys or manually advancing schedules. On PostgreSQL loss restore database access before investigating delayed jobs. On worker loss start a replacement and allow BullMQ locks and database leases to expire.
- SIGTERM or SIGINT stops dispatch and drains active work. Shutdown closes queues, Redis clients and Prisma. API shutdown closes sockets, subscriptions and HTTP. Set the orchestrator grace period above WORKER_SHUTDOWN_MS (30000 by default). Forced termination relies on replay and fencing.
- For production use private Redis with authentication, TLS, noeviction, persistent storage, memory alerts and tested failover. Restrict queue and Pub/Sub write access to trusted backend processes. Budget Prisma pools and Redis connections per replica. Restrict worker network egress independently of application SSRF checks. Validate with representative load before choosing capacity. No public queue controls are exposed.


## Knowledge processing

Configure KNOWLEDGE_SECRET on API, worker and FastAPI and share KNOWLEDGE_STORAGE across Node instances. Knowledge workers handle processing, reindex, retry and cleanup from PostgreSQL job rows. Maintenance sweeps abandoned upload files independently of telemetry retention. See [knowledge recovery](knowledge-base.md).

## Investigation queue

The investigations consumer takes only a strict UUID payload. The PostgreSQL due scan and 135-second lease recover lost dispatch and interrupted processing. A single workspace claim can analyze at a time. Completion commits member inbox rows with dispatchPending. See [lease fencing, budgets and external call ambiguity](investigations.md).

## Transactional email

The mail queue accepts only a delivery UUID. The dispatcher looks back one hour for eligible notices missing a delivery, takes up to 100 and schedules up to 50 due rows. Two jobs per worker can run concurrently. A database claim leases each delivery for two minutes. Delivery rechecks membership, preference or invitation validity. SMTP uses plain text, fixed subjects and a stable message ID. Links are generated at send time. Only digests persist. SMTP failures retry after 30 and 60 seconds, with three attempts and a one-hour age bound. An ambiguous SMTP acceptance followed by a crash can duplicate a message. Monitor failedAt, oldest due time and worker liveness. Missing SMTP leaves delivery unavailable.

## Release operation

The server image runs node dist/worker.js separately. PostgreSQL and Redis readiness precede startup. Redis uses authenticated TCP, AOF and noeviction. A local heartbeat file is updated after shared coordination. See [operations](../operations.md) for queue health, incident triage and recovery. The release defaults to two alert slots, one knowledge slot and disabled uptime execution. Verify isolated egress before changing the release lock.
