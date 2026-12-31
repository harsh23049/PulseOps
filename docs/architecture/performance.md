# Phase 5 local measurements

Run `npm run benchmark` with the isolated pulseops_test configuration and no other workload. The script checks the connected database, uses new fixture IDs and cleans its own data. Node 26.3.0 on macOS, localhost Docker PostgreSQL 16, 50,000 telemetry events in 100 Prisma batches of 500 over about 21 hours, 10,000 observations and 500 resolved incidents. The before run used nine migrations. The after run added migration 10. Times are milliseconds, medians of nine after one warmup except single ingestion and plan runs.

| Operation | Before | After |
| --- | ---: | ---: |
| Prisma ingestion, rows/s | 17,141 | 17,822 |
| Monitoring overview, 24h | 5.648 | 5.503 |
| P95 rule evaluation, 24h | 10.355 | 10.943 |
| Latest 20 observations | 0.921 | 1.038 |
| Incident list and count, first 20 | 5.680 | 5.451 |
| Scoped telemetry delete, 250 rows | 0.791 | 1.052 |
| Global candidate selection, 250 IDs | 7.703 | 0.048 |

EXPLAIN ANALYZE changed from a parallel sequential scan with sorting to an index-only scan on telemetry_events_timestamp_id_idx with 250 heap fetches. The improvement applies to global candidate discovery. The scoped delete including locking got slower. Observations and evaluations use the same timestamp/ID order for retention. Additional indexes increase write and storage costs. Small changes in the other timings need repeated load tests before drawing conclusions. No production throughput inference, rollups, partitioning or percentile approximations. Existing environment-scoped SQL and continuous percentiles remain in use.

## Phase 8 browser sample

Vite's original entry was 1,032.83 kB (298.20 kB gzip). Splitting routes deferred project charts and incident views. The new entry measured 368.54 kB (120.28 kB gzip), with a 459.28 kB project chunk (123.86 kB gzip). The warning threshold was unchanged. This measures entry size, not total transferred bytes across a session.

A local Chrome navigation to the landing page recorded 80 ms through the load event. Server-Timing on a fresh workspace with no telemetry recorded 12.1 ms for the overview handler. Development fixtures and a warm local machine cannot establish production timings. Test the 168-hour percentile sort at realistic ingestion volumes. The first-event poll uses a smaller setup projection and stops after receipt.
