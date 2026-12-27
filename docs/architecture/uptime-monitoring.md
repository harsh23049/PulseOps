# Scheduled uptime monitoring

## Execution and scheduling

The Express server starts CheckScheduler alongside AlertScheduler. Each instance shares overlapping ticks and drains current workers on shutdown. A tick has a fixed cutoff and bounded worker pool. Workers claim the oldest eligible slot by nextCheckAt and ID, excluding disabled checks, archived ancestors, live leases and workspaces already at capacity. A short transaction serializes admission with PostgreSQL advisory lock 48040, counts active leases across processes and conditionally writes a random lease ID and expiration (timeout plus ten seconds). Keep clocks and quota settings aligned across instances.

The worker commits the claim before DNS or HTTP. Completion compares check ID, enabled state, live parents, version, original due time, lease ID and expiration. A successful transaction advances the schedule, inserts the result, updates streaks and commits any incident, timeline and inbox changes. Failed transactions leave the lease recoverable. Logs contain check IDs and categories without URLs, payloads or raw network errors.

An expired lease permits another attempt. Remote requests can repeat after crashes. Only one result can commit per check, version and scheduled instant. Missed slots coalesce into one real observation for the latest aligned slot. Older skipped intervals are counted without generating synthetic results. Edits reset streaks and cooldown, increment version and schedule the first check one interval later. An already running probe can finish but its result cannot update the new configuration. Its lease may reserve capacity until expiry. Disabling or archiving stops scheduling without manufacturing a recovery.

## Availability and incidents

| State    | Meaning                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| UNKNOWN  | Enabled with no completed check for this version                                                                     |
| UP       | First success, ongoing success or confirmed recovery                                                                 |
| DEGRADED | Eligible failures below the threshold while no outage is active                                                      |
| DOWN     | Failure threshold reached, including the period awaiting enough consecutive successes                                |
| BLOCKED  | Policy rejected the destination or tightened execution limits. Streaks reset and any confirmed outage remains active |
| DISABLED | No new work scheduled                                                                                                |

Missing samples leave state unchanged. A failure clears the success streak. A success clears the failure streak. The first confirmed outage produces a BREACH. Continued failure creates observations only. RECOVERY clears the monitoring condition and requires manual resolution of the incident. Another outage reuses an unresolved incident or opens a new one after resolution. The existing inbox notifies current members after an eligible breach or recovery. Cooldown starts at the last unsuppressed breach and suppresses only subsequent breach notices. Socket emission follows commit. See [incident management](incident-management.md).

## Destination policy

Treat every URL, DNS answer and remote response as untrusted. The configuration service and executor both call destination in `backend/src/modules/health-checks/probe.ts`. Only canonical public HTTP on 80 and HTTPS on 443 are accepted. Credentials, queries, fragments, unusual numeric addresses, encoded authorities, scoped addresses and local names are rejected. Public DNS names require multiple ASCII labels. DNS uses cancellable A and AAAA queries. Any prohibited answer fails the whole set. At most 64 addresses are accepted. Review the [IANA IPv4](https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml) and [IPv6](https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml) registries when maintaining the exclusions. IPv6 is conservatively restricted to global unicast 2000::/3 with additional special ranges excluded. Mapped IPv4, private, loopback, link-local, metadata and multicast destinations are blocked.

The native Node client dials the first validated literal address through a dedicated agent. It keeps the original Host, DNS SNI and certificate identity, with certificate verification enabled. No second lookup, environment proxy, redirects, custom headers, scripts or request bodies. The expected status is compared directly, even for redirects. DNS has one try with a 1500 ms resolver timeout. Validation has a three-second deadline. The probe deadline covers DNS through response consumption. Headers are limited to 16 KiB, informational responses to four and streamed bodies to 64 KiB. No body, arbitrary response headers or raw errors are stored. Network failures without an HTTP response have null status.

**Production requirement.** Enforce outbound firewalls and isolate probe networking before deployment. Allow only approved DNS resolvers and public TCP 80/443. Deny metadata, internal networks, control planes, special routes, organization-owned private services on public IP space and translation tunnels across both address families. Disable transparent proxies, restrict cloud credentials and apply outbound rate and abuse monitoring. Application validation cannot determine the routing policy of a deployment.

## Metrics

The API uses inclusive executedAt bounds ending at server time for the last hour, day, seven days or thirty days. Observed check availability equals 100 × successful / (successful + failed). A timeout, DNS, TLS, connection, response-limit or unexpected status failure counts once. Policy blocks and missing slots do not enter this ratio. Empty eligible sets return null. This measures samples only and cannot guarantee continuous availability.

PostgreSQL computes average and continuous P95 directly over measured elapsed milliseconds with an observed HTTP status. The monotonic duration includes DNS and body handling. History includes failed attempts. Downtime episodes count confirmed BREACH transitions in the window. Coverage equals 100 × completed / (completed + missing), counting policy blocks as completed attempts. Missing includes skipped slots clipped to the window and outstanding due slots, including work in progress. Disabled periods create no slots. Historical results span versions. Coverage cannot reconstruct unrecorded gaps discarded when a schedule is reset before its next observation.

## Configuration and limits

| Backend variable           | Default            | Purpose                             |
| -------------------------- | ------------------ | ----------------------------------- |
| CHECK_SCHEDULER_ENABLED    | true outside tests | Enable automatic work               |
| CHECK_POLL_MS              | 1000               | Tick period                         |
| CHECK_BATCH_SIZE           | 25                 | Maximum claims attempted per tick   |
| CHECK_CONCURRENCY          | 6                  | Global live leases                  |
| CHECK_TENANT_CONCURRENCY   | 2                  | Live leases per workspace           |
| CHECK_ENV_LIMIT            | 20                 | Non-archived checks per environment |
| CHECK_WORKSPACE_LIMIT      | 100                | Non-archived checks per workspace   |
| CHECK_MIN_INTERVAL_SECONDS | 30                 | Shortest permitted interval         |
| CHECK_MAX_TIMEOUT_MS       | 10000              | Maximum probe deadline              |

Creation serializes quota checks on the workspace. Disabled checks still occupy quota. Latency aggregation and retained history grow with traffic. Phase 5 can move dispatch to BullMQ while preserving the claim, execution and transactional completion boundary. Redis and BullMQ are absent.

## Verification

1. Apply migrations to development and the isolated pulseops_test database. Run `npm run verify` from the root. The Playwright entry point in `backend/tests/e2eServer.ts` verifies the database, is excluded from the backend build and can send only a fixed test target to the local fixture on port 4012. The application has no policy toggle. The normal backend and frontend test ports remain 4011 and 5175.
2. For a manual check, select a test project environment. Confirm localhost is rejected. Configure a public endpoint you control with two failures and two successes required. Observe UP, then return 503 through three polls. Confirm DEGRADED then DOWN, one incident and a single breach notice per member.
3. Restore HTTP 200 for two checks. Confirm the timeline recovery, acknowledge and resolve, then repeat downtime within cooldown. Confirm another incident without a breach notice. Compare history with analytics, check another workspace is denied, then disable and archive the check.
