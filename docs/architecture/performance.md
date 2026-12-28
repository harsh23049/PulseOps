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
