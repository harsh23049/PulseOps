# Incident management

## Detection and durability

The BullMQ alert worker calls `evaluateDue` in `backend/src/modules/alerts/evaluation.service.ts`. Telemetry ingestion only records samples. Each due rule is locked by ID, configuration version and scheduled slot using PostgreSQL FOR UPDATE SKIP LOCKED. Within this transaction `incidents/detection.ts` processes a new AlertEvent before advancing the schedule. Trigger severity, detection time and the linked immutable evaluation preserve the original comparison, samples, value and window even across rule edits.

A transaction commits the evaluation, alert transition, incident, timeline and inbox together. Rollback leaves the persisted claim due across process restarts. The scheduler can coalesce missed slots, so retrying an evaluation may sample a later window. There is no committed new transition awaiting a separate process. A partial unique index permits one unresolved incident per rule. Unique trigger and timeline event links prevent duplicate processing. An incident row lock orders condition updates against version-checked user edits. The timeline uses a database sequence for ordering, including multiple entries in one transaction.

On a continued measured breach for an already active rule, inspect only the latest transition of its current version. If it is an unlinked Phase 2 breach, import it once using its original timestamp and mark the entry reconciled. No retrospective notices. Pending, missing data, old recovered episodes, disabled rules and archived sources never initiate backfill. If an old breach recovers before reconfirmation its events remain in alert history only.

## Workflow and collaboration

OPEN can become ACKNOWLEDGED or RESOLVED. ACKNOWLEDGED can become RESOLVED. Resolution is terminal and manual. A confirmed recovery records recoveredAt and clears conditionActive without changing status. Missing data cannot confirm recovery. A new breach reuses an unresolved incident, retains the initial detection and current severity, and clears recoveredAt. Earlier recoveries remain in the timeline. Resolution during firing leaves the condition visibly active. Continued firing cannot reopen the incident. Recovery attaches to the closed incident and the next confirmed breach starts another one.

Reconfiguration, disable and archive reset monitoring without inventing a recovery. The system records these resets on outstanding incidents and preserves the original evidence. A subsequent confirmed breach on that rule still reuses any unresolved incident. Member removal clears assignment with a system entry and deletes the departing member's incident notices. User display names are snapshots on comments and human timeline actions. There are no timeline edit or deletion routes. See [API and permissions](../api/incidents.md).

## Notifications and limits

All current workspace members, including the actor, receive breach, repeat breach, severity change, recovery and resolution notices. Assignment goes only to the new assignee. No notice for acknowledgement, comments, unassignment or source resets. Cooldown suppresses only the corresponding breach notice. A unique event and user pair guards the inbox. Socket delivery runs after commit with a fresh membership and active session check. Only notification data goes to the authenticated user room. Clients refetch on connection and push. Background changes without a notice appear on the next incident query refresh (30 seconds in a visible tab). Reopen the inbox after a missed push.

Fan-out cost grows with workspace size. [Redis coordination](distributed-workers.md) distributes session revocations and post-commit inbox IDs. Each API reauthorizes local recipients. Pending inbox rows survive queue loss. Retention excludes linked evidence. External delivery remains deferred.

## Health check sources

ALERT_RULE and HEALTH_CHECK share `applyTransition` in `incidents/detection.ts`. For [scheduled uptime monitoring](uptime-monitoring.md), the guarded check update owns the source row lock. The same transaction writes the observation and passes confirmed transitions to `recordCheck`. HealthTrigger evidence includes sanitized outcome, latency, status and version. Queries scope either source through its environment and project. A trigger cannot belong to a different rule or check. Check edits, disabling and archival record system entries for outstanding incidents without fabricating recovery. The same cooldown, assignment, acknowledgement and owner resolution policies apply to both sources.

## Verification

1. Configure the isolated pulseops_test database, deploy migrations and run `npm run verify`. The Playwright workspace scenario uses ports 4011 and 5175, a rotated key, the compiled demo and the real scheduler.
2. For manual reproduction follow [the alert traffic recipe](alert-engine.md#manual-verification). Keep Incidents open in a second tab. Healthy traffic creates nothing. Two firing windows produce one incident and a single breach notice per member.
3. Assign, acknowledge and comment. Confirm recovery keeps the incident acknowledged. Resolve with notes and trigger a fresh breach within cooldown. Check two incidents, the second with suppressed alert evidence, and only one breach notice. Try the detail, comments and timeline under a different workspace. Confirm denial. Archive the rule and revoke the key.
