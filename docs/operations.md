# Operations, recovery and incident response

## Release blockers

**Public release blocked.** The [per-package register](image-findings.md) compares the original Phase 9 reports to the January 1 rerun. Trivy 0.69.3 scanned all seven Linux ARM64 images with HIGH and CRITICAL, including unfixed findings. The local S3Proxy fixture is outside this set and remains unsuitable for public use. The release job now scans all seven before deciding whether to package them. A finding or scanner failure stops packaging. No exceptions or suppressions.

| Image | Final MB, decimal | Before H / C | After H / C | Action |
| --- | ---: | ---: | ---: | --- |
| Shared API and worker | 585 | 11 / 1 | 11 / 1 | Keep Node 24 slim, OpenSSL, Prisma engine and production modules |
| One-shot migration | 1079 | 11 / 1 | 11 / 1 | Keep isolated Prisma CLI and direct connection |
| Web | 102 | 9 / 0 | 1 / 0 | Build Caddy 2.11.9 with Go 1.27.5, x/net 0.64.0 and compress 1.20.2 on clean Alpine |
| Processor | 762 | 21 / 2 | 12 / 1 | Remove pip, bootstrap tooling and optional SQLite support. Verify PDF, ONNX, Gemini SDK and Uvicorn imports |
| PostgreSQL | 433 | 32 / 1 | 0 / 0 | Alpine updates and direct postgres user remove the need for gosu |
| Redis | 71 | 13 / 0 | 0 / 0 | Alpine updates and explicit redis user |
| Qdrant | 295 | 54 / 0 | 53 / 0 | Refresh Debian 13 and remove the unused web dashboard |
| **Matches** | | **151 / 5** | **88 / 3** | **63 → 20 distinct CVEs, 132 → 67 distinct advisory/package records** |

Counts are scanner observations from separate dates. Scanner databases change. The same residual totals were observed before and after the final database refresh. Refresh base digests and package indexes in a reviewed rebuild, test on the target architecture and rescan. No remaining row has a fixed version in this scan. The automatic release runner targets AMD64, so these local images cannot be promoted as evidence for that architecture. Existing database volumes must already allow PostgreSQL UID 70 and Redis UID 999 to write. Verify ownership on restored copies before any upgrade.

### Remaining risk

- **Critical CVE-2023-45853** occurs three times in Debian 12 zlib1g 1:1.2.13.dfsg-1+deb12u1. [Debian](https://security-tracker.debian.org/tracker/CVE-2023-45853) excludes the vulnerable contrib MiniZip code from this build. The package is present but there is no evidence the flagged writer is supplied by it. All three remain gated.
- **Public edge CVE-2026-116587** remains in go-jose/v3 v3.0.5. Crafted RSA JWK processing can exhaust resources. Caddy terminates TLS and handles ACME. The admin API is off and no client JWK endpoint is configured. Reachability through other library paths is unresolved. Track an upstream patched Caddy dependency graph.
- **CVE-2026-146838** affects glibc on both Debian releases. [The tracker](https://security-tracker.debian.org/tracker/CVE-2026-146838) describes specific CP1255 wide-character conversion conditions. The library is loaded, including by Qdrant, but the application exposes no charset selection for this conversion. **CVE-2025-69720** affects ncurses. No untrusted terminal configuration path was identified.
- **Qdrant SQLite** findings CVE-2026-119373, CVE-2026-119374, CVE-2026-154739, CVE-2026-154740 and CVE-2026-159452 affect FTS5. CVE-2026-119379 affects changesets and CVE-2026-119586 concerns CLI recovery. The binary's ldd output showed no direct SQLite dependency. No sqlite3 shell was found. Simulated removal conflicts with util-linux via liblastlog2. Avoid breaking core packages. Keep the API private and keyed, and rebuild when the base is patched.
- **Local utilities** include CVE-2026-76642, CVE-2026-78408, CVE-2026-78409 and CVE-2026-78410 (mount/namespace operations), CVE-2026-16742 (homed, libraries present), CVE-2026-54369 (ACL handling), CVE-2026-41992 (gzip LZH), CVE-2026-9538 (Perl tar) and CVE-2026-91094 (dpkg quilt). No service route intentionally runs these operations on uploads. Restrict shell access and avoid granting mount privileges. None of these assessments proves absence of exploitation.

A generic switch from Bookworm to Trixie would retain glibc exposure and introduce new system dependencies. A musl switch needs independent Prisma and ONNX compatibility evidence. Removing files inherited from earlier layers can reduce runtime exposure without reclaiming transfer bytes. Preserve release artifacts by digest. The Go toolchain stays in the builder. No application dependency upgrade was indicated by runtime audits.

The browser's generated SDK endpoint uses the same public origin. Scheduled uptime remains locked in production mode until probes run with independently enforced egress policy. Block metadata, loopback, private IPs, infrastructure and admin ranges in both address families, including after DNS resolution. Preserve DNS pinning, certificate verification and redirect restrictions. API and worker access to private data prevents treating their shared outbound interface as a dedicated probe sandbox.

Keep generation off pending a bounded live test and explicit cost approval. Guard the Python service as an internal trust boundary. PDF parsing has application limits, a non-root user, memory cap, read-only filesystem and restricted network, but no dedicated per-document VM sandbox. Keep upload access controlled. Document owners must review retained objects and orphaned uploads after uncertain DB commits. Remote cleanup retries archived versions. It never scans and purges a bucket by default.

## Monitor and respond

Use the Compose command for the intended environment as dc. Never expose Docker, diagnostics or queue controls to the public.

- Check `dc ps`, `dc exec -T api node dist/jobs/diagnostics.js`, `docker stats --no-stream` and restricted logs. Monitor API readiness and error status counts by request ID. A worker heartbeat older than 15 seconds indicates missing progress. Its health check tests the current container's local heartbeat. The diagnostics command counts shared heartbeats and queue depths. The API stays available for monitoring if the optional processor fails.
- Alert on sustained 5xx increases, missing heartbeats, oldest alert lag over two evaluation intervals, growing queue depths, failed jobs, processor failures and memory or disk approaching limits. Establish baselines and page an operator through an independent system. No external monitoring service is provisioned.
- For login failures check the exact public origin, trusted hops, Secure cookie, session expiry and Redis. Preserve CSRF. For stalled incidents inspect DB connectivity, worker status, Redis noeviction and oldest due rows. Restore Redis and watch PostgreSQL reconciliation before retrying. Redis loss may invalidate OAuth grants and reset rate-limit windows. Do not flush shared Redis.
- For search failures check /ready privately, bucket connectivity, model checksum, collection dimension, Cosine distance, payload indexes and document state. Restore the original bytes before reindexing. Retry a failed job via the authorized UI. For SMTP verify identity, TLS, domain alignment and failure timestamps. Suppress duplicates after ambiguous delivery. Investigate provider and quota failures using execution status and actual usage, never customer content in logs.
- Registration is capped at four attempts per IP per 15 minutes. Check downstream abuse separately. Uploads are capped at 2 MiB, with 100 documents and 100 MiB per workspace by default. Alert limit is 50 per environment. AI budget defaults to 500,000 rolling tokens with a 36,096 reservation. Queue history defaults to 500 entries or 24 hours. Raw data grows while retention is off. Do not turn on deletion without reviewing a dry run and obtaining authorization.

## Backup and restoration

Proposed policy only. Encrypt backups, use separate restricted off-host storage, check integrity daily and rehearse restoration before upgrades. Target daily logical backups plus WAL archiving for production, weekly host snapshots, versioned documents and periodic Qdrant snapshots. Set actual retention, RPO and RTO with the owner. A host snapshot alone cannot guarantee transaction consistency.

1. Quiesce writes, stop consumers and record the release SHA, image digests, Prisma state, namespace, model revision and bucket version manifest. Use a private directory with umask 077. Run `dc exec -T postgres pg_dump -U postgres -Fc --no-owner --no-acl ops > "$BACKUP/ops.dump"` with a fresh filename. Validate with pg_restore --list. Protect backups as secrets.
2. Copy the private document versions corresponding to the DB's UUIDs and verify SHA-256. From an authenticated private client create Qdrant snapshots with POST /collections/{collection}/snapshots, download the named snapshot and verify integrity. Save encrypted configuration separately. Never export customer data into CI logs or artifacts.
3. Restore only into a new isolated project with new credentials, clean PG volume and empty bucket. Start PostgreSQL, Redis, Qdrant and object storage first. Verify the runtime role exists and no application tables exist. Run `dc exec -T postgres pg_restore -U postgres -d ops --single-transaction --exit-on-error --no-owner --no-acl < "$BACKUP/ops.dump"`. Stop immediately on errors. Run prisma migrate status and a drift check before enabling writers. Do not run migrations before loading a full schema dump.
4. Copy the selected object versions into the new bucket. Restore snapshots to a compatible new collection through authenticated Qdrant snapshot upload, or rebuild vectors from documents. Reindex each ready document through its workspace, track completion, test citations and deny access from unrelated tenants. For model changes use a new collection prefix and backfill before switching. Never remove the old collection automatically.
5. Start workers against a distinct Redis namespace with outbound delivery isolated. Verify due rows, incident timelines, investigations and tenant memberships. Do not replay email or billable generations from a recovery environment. Restart login sessions deliberately after key changes.

The local rehearsal restored 3 users, 175 telemetry events, 2 incidents, 10 timeline events, 1 document and 13 migrations into a second Compose project. Matching ownership and checksum were checked. The worker rebuilt searchable vectors with a fresh Qdrant volume. The original investigation count was zero. A separate disposable database exercise using history.sh restored a synthetic failed investigation linked to a resolved incident and its workspace. This does not establish live Gemini report quality or backup recovery time.

## Rollback and rotation

Keep the prior approved application images, manifest, environment revisions and backups. During a failure halt promotion and freeze writes. If schema and queue formats remain compatible, drain workers and restore prior SHA-tagged app images using Compose with --no-build. Recheck probes, sockets and user workflows. Otherwise deploy a forward fix or restore a new isolated environment and perform a reviewed cutover. No automatic database downgrade. No previous public release exists for a production rollback drill.

Rotate one credential group at a time with approval. Create new restricted keys, deploy consumers, verify health and revoke the previous keys. Coordinate internal processor secret replacement and JWT session invalidation. Changing PostgreSQL environment values alone does not change an existing role password. Rotate roles through an authenticated database administrator. Rotate OAuth client and mail credentials in their provider dashboards. Require SPF authorization, DKIM signing and DMARC alignment before sending approved mail.

Local rollback rehearsal used two Phase 9 image builds against the recovered 13-migration database. The earlier build and the restored candidate both reached healthy status. Diagnostics confirmed Redis, database, processor, object storage and one active worker after each change. No migration was reversed. Public rollback is unverified.
