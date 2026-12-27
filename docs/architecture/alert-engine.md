# Alert detection engine

The Express server starts an in-process scheduler outside the ingestion path. The PostgreSQL rule row owns configuration, the next due instant and the detection counters. No external queue is required. The [alerts API](../api/alerts.md) defines configuration bounds.

## Timing and ownership

- The first due instant is one frequency after creation or reconfiguration. At each poll, select enabled, unarchived rules under live projects and workspaces. Order by due time and ID. A bounded cursor walks a fixed sweep to prevent a batch of failing rules starving later rules.
- Evaluate only the latest due slot aligned to the persisted schedule. For example, a rule due at 12:00 with a minute period checked at 12:03:27 evaluates 12:03 and advances to 12:04. Missed slots neither increment nor reset counters. The scheduler resumes from the database on restart. It cannot reconstruct missing traffic.
- Shared monitoring SQL reads the verified environment and inclusive interval [scheduled time minus window, scheduled time]. Request timestamps, rather than ingestion times, determine membership. An exact boundary can appear in adjacent windows. Late arrivals do not revise previous results. Values use dashboard precision (two decimals for percentages and latency) and PostgreSQL continuous percentiles.
- Only completed HTTP events are reported by the current SDK. Its aborted and timed-out counters stay local. No requests means a null value even for count metrics. Requests with no 5xx responses give a valid zero error count and rate. Below the sample minimum any available measurement remains visible but cannot trigger or recover.

## State transitions

| Input                  | Result                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Newly configured       | NORMAL, inactive, no previous value                                                                                   |
| Insufficient samples   | INSUFFICIENT_DATA, reset both streaks, preserve active flag                                                           |
| Breach while inactive  | Increment breach streak, reset recovery streak. PENDING until the configured count, then FIRING with one BREACH event |
| Breach while active    | FIRING, clear recovery streak, no repeat event                                                                        |
| Healthy while inactive | NORMAL, clear streaks                                                                                                 |
| Healthy while active   | Clear breach streak and remain FIRING until the recovery count. Then clear active and persist one RECOVERY            |

Cooldown is measured from the last unsuppressed breach. A new episode within cooldown still emits a BREACH with notificationSuppressed set to true. It does not extend cooldown. Recoveries always pass through. This phase sends no notifications. Every edit, including disable or archive, increments version, clears state, cooldown and streaks and cancels old work without synthesizing recovery. Existing history retains measurement definitions and version. Archived rules have no next slot and are hidden from ordinary API reads.

## Reliability and integration

Each evaluation locks the matching rule ID, version and due time with PostgreSQL FOR UPDATE SKIP LOCKED. A concurrent edit either commits first and invalidates the claim or waits, then resets the old sequence. A transaction commits the evaluation, optional event and rule advancement together. Unique (rule, version, scheduled time) and unique event evaluation ID guard against duplicates. A failed transaction leaves the slot due. The next sweep can retry it or coalesce later slots.

The scheduler shares overlapping ticks, isolates worker errors and awaits the current batch at shutdown. Configure ALERT_SCHEDULER_ENABLED (defaults off in test), ALERT_POLL_MS (250–60000, default 1000), ALERT_BATCH_SIZE (1–100, default 25) and ALERT_CONCURRENCY (1–8, default 3). Set the poll period below the shortest frequency. Playwright explicitly enables the test scheduler. The test server verifies the connected database before listening.

Phase 3 can consume committed AlertEvent rows by event ID through readAlertEvent in evaluation.service.ts. Process each ID idempotently, use the attached snapshot and environment, and handle version changes separately from recovery. Database persistence alone does not guarantee delivery to external consumers. No incident lifecycle exists yet.

Raw aggregation costs grow with traffic and window length. The 12-second SQL statement and 15-second transaction deadlines bound each attempt. High load can skip slots. History retention, alert delivery and distributed scheduling are deferred.

## Manual verification

1. Apply migrations to both databases, configure the isolated test database and run npm run verify. The workspace Playwright scenario runs the compiled demo and SDK with a temporary project key.
2. For a manual check, open a test project, choose one environment, generate a key and start the compiled demo with that environment's key and the test backend endpoint.
3. Create ERROR_COUNT GTE 5 with a five-second window and frequency, five minimum samples, and both streak requirements set to one. Send batches of ten GET /api/users requests until NORMAL. Switch to GET /api/error for two checks. Keep successful traffic flowing until the error window clears, then repeat the errors.
4. Confirm BREACH, RECOVERY, BREACH in chronological order. The second breach should be marked suppressed during cooldown. Switch environments to check isolation, archive the test rule and revoke the key.
