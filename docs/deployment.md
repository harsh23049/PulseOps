# Deploying PulseOps

**Release blocked.** This checkout has been exercised in isolated Docker on ARM64. No staging or public deployment exists. [Security findings and limitations](operations.md#release-blockers) must be resolved before promotion. Deployment jobs fail closed on high or critical scan findings.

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
| Worker | node dist/worker.js, same dependencies, optional SMTP | 95 / 640 MiB | Keep running. Scale with queue depth and DB connection limits. One alert slot and one indexing slot per process. |
| Processor | Uvicorn app.main:app on 8000, model and Qdrant | 288 / 1536 MiB, 2 CPU cap | /live and /ready. Each process loads its own 87 MiB model cache. Loss delays indexing and search. |
| PostgreSQL | postgres on 5432, pg volume | 62 / 768 MiB | Authoritative state. Three connections per API or worker, pool timeout 8s. Never start two primaries on a volume. |
| Redis | redis-server on 6379, cache volume | 12 / 384 MiB | 192 MiB data cap, noeviction, AOF every second. Queue and auth coordination fail during outages. |
| Qdrant | HTTP 6333 on vectors network, storage and snapshots | 162 / 768 MiB | Replica strategy requires separate design. Local sample storage was 1.5 MiB. |
| Object store | External HTTPS bucket, local S3Proxy on 9000 | fixture 98 / 768 MiB | Use a separate bucket per environment. Failed uploads return 503. Never use fixture credentials remotely. |

Memory is a single Docker stats sample after synthetic activity. The API and AI first reported healthy approximately 15 seconds after start with cached images. Download, build, migration and certificate times are separate. The components share the VM charge listed in [costs](hosting.md).

### Continuation measurements

The table above preserves the original memory sample alongside current limits. After the same small synthetic workload, Docker stats showed the following. These samples are neither peaks nor controlled benchmarks.

| Service | Original MiB | Current MiB | Current CPU % |
| --- | ---: | ---: | ---: |
| Web | 66 | 22.13 | 0.10 |
| API | 73 | 72.55 | 0.15 |
| Worker | 95 | 74.61 | 9.99 |
| Processor | 288 | 220.30 | 0.22 |
| PostgreSQL | 62 | 57.67 | 0.27 |
| Redis | 12 | 20.14 | 0.63 |
| Qdrant | 162 | 101.80 | 1.71 |
| Total excluding fixture | 758 | 569.20 | |
| Local storage fixture | 98 | 97.78 | 0.09 |

The shared database pool budget dropped from ten to six connections for one API and worker, with an eight-second timeout. One alert slot reduces concurrency and may increase lag. OMP_NUM_THREADS=1 and MALLOC_ARENA_MAX=2 limit processor overhead. Keep one model process and existing container ceilings. Qdrant retains persistent storage without its web dashboard. Keep Node heap defaults and Redis persistence. Do not infer sustained idle savings or throughput from this sample. Measure p95, peak RSS, queue age and DB wait under representative uploads, indexing and reconnects before downsizing. Monitor Docker disk, retained volumes, object versions, AOF, WAL and snapshots. No destructive retention or automatic volume pruning. See [image sizes](operations.md#release-blockers).

## Reproduce the rehearsal

From a clean checkout with Docker running, npm dependencies installed and Chrome available, reserve loopback port 8443. Run `sh infrastructure/release/check-local.sh`. It creates new credentials under a private temporary directory, a new Compose project and dedicated volumes. It builds all targets, migrates a blank DB, initializes an authenticated local bucket before worker startup, checks Chrome, packs and installs the SDK outside the repo, generates bounded traffic, exercises reindex, outage recovery and deletion, then removes only its disposable project containers and networks while retaining named volumes. Never point this script at public infrastructure. The browser trusts the local fixture certificate only in its ephemeral context. The SDK separately validates the chain against Caddy's exported local root. No system trust settings change.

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

## Integration configuration checklist

Use the protected runtime.env from step 3. Leave unconfigured groups empty. Never share provider secrets or put them in the browser build.

1. **Origin**. Set PUBLIC_HOST to the approved DNS hostname, BIND_IP to the approved host interface, HTTPS_PORT=443 and PORT_SUFFIX empty. Confirm DNS A and any AAAA records reach the same TLS listener. Compose derives FRONTEND_URL and CORS_ORIGIN. Keep VITE_API_URL=/api/v1, TRUST_PROXY=1 and Secure HttpOnly Lax refresh cookies. Verify HTTPS redirects at the perimeter if port 80 is permitted separately.
2. **Objects**. Populate S3_ENDPOINT with the private bucket service HTTPS origin without a bucket path. Set S3_REGION, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY. Verify HeadBucket, conditional PutObject with If-None-Match, checksum, scoped read/delete and version recovery. Require bucket creation before starting workers. Do not use the local initializer remotely.
3. **Google**. Create a Web OAuth client with an approved consent screen and test users. Register the HTTPS origin and both exact URIs under that origin, /api/v1/auth/google/callback and /api/v1/auth/google/link/callback. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Compose derives GOOGLE_CALLBACK_URL and GOOGLE_LINK_CALLBACK_URL for the API. Verify interactive sign-in, denial, link and unlink separately.
4. **Mail**. Verify a sending domain, SPF, DKIM and DMARC. Supply SMTP_FROM as a bare address, SMTP_HOST, SMTP_PORT=587 for required STARTTLS or 465 for implicit TLS, SMTP_USER and SMTP_PASSWORD together. Verify allowed outbound routes and certificate trust. Use an approved test inbox to check verification, reset and opt-in delivery. Do not enable on blocked ports.
5. **Generation**. The current manifest fixes AI_INVESTIGATION_ENABLED=false on API, worker and processor. The processor has only private networks. A future reviewed configuration must allow restricted provider egress, inject AI_PROVIDER=gemini, GEMINI_API_KEY and an account-verified GEMINI_MODEL only into FastAPI, then enable AI_INVESTIGATION_ENABLED on all three. An env file alone cannot enable it. Use an approved unbilled project with quota controls and synthetic evidence only. If access requires billing, stop. Confirm a bounded manual investigation before considering automatic runs. Neither importing the SDK nor local evaluations verifies Gemini.

## Commands after approval only

Use GitHub CLI with approved repository access, an AMD64 staging host, the reviewed workflow on the default branch, and both protected environment gates configured as above. Validate the SHA against the signed-off candidate before dispatch. This workflow can progress to production, so require a separate manual production approval. Never dispatch for a local demo.

```sh
git fetch origin develop
sha=$(git rev-parse origin/develop)
test "$sha" = "$(git rev-parse HEAD)" || exit 1
gh run list --workflow ci.yml --commit "$sha" --event push
# Stop unless CI succeeded and the SHA and all prerequisites are approved.
gh workflow run release.yml --ref develop -f sha="$sha"
gh run list --workflow release.yml --commit "$sha"
```

After identifying the matching run, use `gh run watch RUN_ID --exit-status`. Inspect all seven scans before any transfer. The workflow invokes infrastructure/release/deploy.sh after checksum verification. Hold production until staging checks, monitoring, backups, restore and rollback are signed off.
