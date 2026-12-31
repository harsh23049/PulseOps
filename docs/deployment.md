# Deploying PulseOps

**Release blocked.** This checkout has been exercised in isolated Docker on ARM64. No staging or public deployment exists. [Security findings and limitations](operations.md#release-blockers) must be resolved or individually triaged before promotion. Deployment jobs fail closed on high or critical scan findings.

## Architecture and initial sizing

```mermaid
flowchart LR
  Browser -->|443 HTTPS and WSS| Web[Caddy and static SPA]
  SDK -->|443 HTTPS| Web
  Web -->|ingress 4000| API[Express]
  API --> PG[(PostgreSQL)]
  Worker[BullMQ worker] --> PG
  API <--> Redis[(Redis)]
  Worker <--> Redis
  Worker --> AI[Private FastAPI]
  API --> AI
  AI --> Q[(Qdrant)]
  Worker --> Bucket[Private S3]
  API --> Bucket
  Worker -. optional TLS .-> SMTP
  API -. optional HTTPS .-> Google
```

The single-host option uses Linux x86-64 with Docker Engine and Compose v2 or later. Build off-host. Require a private network, firewall, encrypted disk and off-host backups. Only Caddy publishes a port. All other service ports stay internal. Reserve shared CPU for the OS. These are starting budgets for small workloads, with no load or availability guarantee.

| Service | Process and dependencies | Local sample / limit | Failure and scaling |
| --- | --- | --- | --- |
| Web | Caddy, /srv, API, certs and config volumes | 66 / 192 MiB | SPA stays available during API failures. Preserve certificate state. |
| API | node dist/server.js, TCP 4000, PG, Redis, S3, processor | 73 / 512 MiB | /api/v1/health/live and /ready. Scale with shared Redis adapter, exact proxy hops and polling affinity. |
| Worker | node dist/worker.js, same dependencies, optional SMTP | 95 / 640 MiB | Keep running. Scale with queue depth and DB connection limits. Two alert slots and one indexing slot per process. |
| Processor | Uvicorn app.main:app on 8000, model and Qdrant | 288 / 1536 MiB, 2 CPU cap | /live and /ready. Each process loads its own 87 MiB model cache. Loss delays indexing and search. |
| PostgreSQL | postgres on 5432, pg volume | 62 / 768 MiB | Authoritative state. Five connections per API or worker, pool timeout 8s. Never start two primaries on a volume. |
| Redis | redis-server on 6379, cache volume | 12 / 384 MiB | 192 MiB data cap, noeviction, AOF every second. Queue and auth coordination fail during outages. |
| Qdrant | HTTP 6333 on vectors network, storage and snapshots | 162 / 768 MiB | Replica strategy requires separate design. Local sample storage was 1.5 MiB. |
| Object store | External HTTPS bucket, local S3Proxy on 9000 | fixture 98 / 768 MiB | Use a separate bucket per environment. Failed uploads return 503. Never use fixture credentials remotely. |

Memory is a single Docker stats sample after synthetic activity. The API and AI first reported healthy approximately 15 seconds after start with cached images. Download, build, migration and certificate times are separate. The components share the VM charge listed in [costs](hosting.md).

## Reproduce the rehearsal

From a clean checkout with Docker running, npm dependencies installed and Chrome available, reserve loopback port 8443. Run `sh infrastructure/release/check-local.sh`. It creates new credentials under a private temporary directory, a new Compose project and dedicated volumes. It builds all targets, migrates a blank DB, initializes an authenticated local bucket, checks Chrome, packs and installs the SDK outside the repo, generates bounded traffic, exercises reindex, outage recovery and deletion, then stops the project. Never point this script at public infrastructure. The browser trusts the local fixture certificate only in its ephemeral context. The SDK separately validates the chain against Caddy's exported local root. No system trust settings change.

For individual steps use the generated project and local.env with `docker compose -p PROJECT --env-file PATH/local.env -f infrastructure/release/compose.yml -f infrastructure/release/local.yml`. Export TAG equal to the generated project name when reusing that rehearsal. Keep the existing development stack separate. Inspect disk usage and remove only explicitly identified disposable assets after approval. No volume deletion is automated.

## Stage and promote after approval

1. Clear scan blockers. Enable reviewed GitHub Environments named staging and production. Require independent reviewers, restrict branches and disable self-approval. The workflow_dispatch definitions must be present on the default branch for UI dispatch. Do not merge solely to run a workflow. Review through a normal PR when authorized.
2. Create separate hosts, networks, DNS names, credentials and private buckets after approval. Use a dedicated deployment account with tightly controlled Docker access. Restrict SSH to authorized deployment sources. Deny inbound traffic except 443 and authorized administration. Permit ACME TLS-ALPN validation on 443. Require outbound filtering for metadata, internal and administration ranges. Allow only needed private service paths and approved provider destinations. Validate the policy from the host and containers.
3. Copy the keys from infrastructure/release/release.env.example into a protected secret store. Materialize /etc/pulseops/STAGE/runtime.env mode 0600 on each host. Use PUBLIC_HOST without scheme or port, BIND_IP pointing at the approved interface, HTTPS_PORT=443 and empty PORT_SUFFIX. Set a distinct alphanumeric NAMESPACE. Use individually generated hex values from a password manager or `openssl rand -hex 32` for both database passwords, Redis password, VECTOR_KEY, JWT_SECRET and KNOWLEDGE_SECRET. Never reuse local material. PG initialization reads these only on a new volume. Do not print resolved Compose settings.
4. Supply a dedicated private path-style S3 endpoint over HTTPS, region, bucket and restricted key pair. Allow GetObject, PutObject and DeleteObject under documents/ and bucket health access. Deny public access, enable encryption, versioning and off-site copies. Test conditional writes and checksum verification with the selected vendor. The local adapter uses UUIDs, a 2 MiB bound and SHA-256 verification against PostgreSQL before indexing. No public links are issued.
5. Set DEPLOY_SSH_HOST (user@host), DEPLOY_SSH_KEY and pinned DEPLOY_KNOWN_HOSTS in each environment's secrets. Set APPROVED_SHA as an environment variable only for the reviewed commit. After checking backup and restore evidence, record that SHA in /etc/pulseops/STAGE/backup-confirmed-sha. Use TAG from the workflow. For a first deployment document that the target is empty. Never point either environment at development or test volumes.
6. Run the isolated rehearsal. Dispatch the release workflow for the exact verified develop SHA. A fresh build and scan precede any transfer. It uses a checksummed temporary artifact and identical images for both stages. The migration job connects directly, separately from the runtime role. Stop writes during incompatible upgrades. Prisma deploy runs once per environment, followed by status, services, diagnostics and HTTPS probes. Archive the image IDs, Git SHA, scan output, approvals, backup IDs and smoke evidence. Preserve a copy of the previous working images.
7. Before approving production, test registration, refresh, CSRF and sockets in a real staging browser. Test a separate SDK installation with one short-lived key, alert, assignment, recovery, resolution, search, tenant denial and service restarts. Revoke the key. Test external integrations only with their own approvals. Repeat against production with isolated demo resources after approval. Never generate customer traffic. Verify TLS certificate renewal and rollback on staging.

Production uses a single HTTPS origin for the SPA, /api/v1 and /socket.io. Caddy forwards one trusted hop. Adding another proxy requires revalidation. Email links and Google callbacks use this origin. Use backend/.env.example and ai-service/.env.example for all limits and optional switches. Release Compose deliberately fixes production mode, Secure Lax cookies, same-origin CORS, disabled retention, disabled probe execution and disabled generation. The public overlay enables outbound routing for API and worker only. It does not implement a host firewall. Keep untrusted signups behind a controlled access gateway until per-account quotas and abuse monitoring are verified. The SDK path still needs API-key authentication.
