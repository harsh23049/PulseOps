# Advisory incident investigation

## Boundaries and operations

Express owns [the public API](../api/investigations.md). The incident page polls active history and displays saved facts, evidence links, qualitative assessments and human reviews separately. Members can submit notes and ratings. Only owners and admins can spend workspace capacity, change settings or record decisions about a hypothesis. Reviews append to the original analysis. Human confirmation records a reviewer's judgment and never resolves an incident.

Configure the shared KNOWLEDGE_SECRET and KNOWLEDGE_URL as for [retrieval](knowledge-base.md). The defaults in backend/.env.example and ai-service/.env.example keep generation disabled. Both services must opt in. Only Python reads GEMINI_API_KEY. AI_PROVIDER selects gemini. GEMINI_MODEL defaults to [Gemini 3.6 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash), listed as stable with structured outputs. The official google-genai client checks model access and generateContent support before requesting [schema-constrained JSON](https://ai.google.dev/gemini-api/docs/structured-output). Internal POST /availability indicates local configuration only. POST /investigate uses the same bearer, request ID, transport and payload guard as the knowledge service.

## Lifecycle and recovery

A workspace transaction lock serializes admissions. A partial unique index excludes concurrent active runs per incident. Automatic discovery runs every 30 seconds for configured severities, selecting the latest unresolved incident created in the last five minutes after opt-in and without previous investigations. It runs on behalf of a current owner. The default minimum automatic interval is one hour. Storms can skip incidents. Detection and incident writes have no provider dependency.

PostgreSQL records QUEUED before dispatch. BullMQ uses the investigation UUID as job ID and sole payload field. Workers rediscover up to 100 due records per poll. AI_CONCURRENCY defaults to two per worker. A workspace lock serializes claims for one active lease per workspace. Each attempt gets 135 seconds. The attempt number, expiry and unfinished state fence writes. Workers save the bounded snapshot before ANALYZING. States proceed from COLLECTING_EVIDENCE to ANALYZING and COMPLETED, FAILED or CANCELLED. Cancel prevents result publication. It cannot recall an in-flight request. Graceful worker shutdown uses the existing consumer drain. A crashed worker leaves reclaimable work. Interrupted executions retain timestamps. An exhausted lease can produce a terminal bookkeeping attempt without generation.

Temporary errors start with three seconds of exponential backoff. Provider rate limits start at 60 seconds. AI_MAX_ATTEMPTS defaults to two, maximum three. The transport timeout is 95 seconds and each SDK operation has AI_REQUEST_TIMEOUT seconds (30 by default, maximum 45). One model lookup and at most one generation per attempt. No recursive tool calls. The service saves reported input, candidate and total token counts on success. Invalid responses, timeouts or crashes can consume billable tokens without recorded usage. Retrying ambiguous failures can repeat paid calls. The rolling 24-hour request cap and per-attempt limits bound spend indirectly. The workspace ledger serializes dispatch reservations under a workspace row lock. It charges 36,096 tokens per attempt against a rolling 24-hour budget (default 500,000), replacing the reservation with provider-reported total when available. Unknown outcomes retain the full charge until they age out. Dispatch counts include possible failures before generation. Missing usage cannot establish provider billing. No verified price table is configured.

The engineering vocabulary keeps selected negations and relationship words in order. It discards credential-like spans, numbers and most identifiers. Filtering can change meaning or lose causal context. Compare the original authorized evidence before acting.

Terminal updates and member-bound persistent notifications commit together. The existing pending dispatch loop delivers through the authenticated Socket.IO path. One inbox row per investigation and user. No interim retry notifications. Restore configuration or connectivity and retry a failed record to create a new history entry.

## Read-only evidence contract

The collector in backend/src/modules/investigations/evidence.ts accepts trusted UUIDs, resolves incident ownership again and validates strict source projections. The application fixes the sequence. No model-selected tool or arguments exist. Steps record durations, counts, truncation and retrieval status. The collection deadline is checked between steps at 20 seconds. Database calls are not forcibly interrupted by that deadline.

| Source | Bound and provenance |
| --- | --- |
| Incident | Current state, recovery and resolution, five timeline events and five recent comment topic sets |
| Alert | Original evaluation ID, metric, window and threshold, current rule streak and up to five related outcomes |
| Health | Trigger observation ID, availability, status, latency, failure streak and up to six recent observations |
| Telemetry | Five minutes before and up to five minutes after detection, latest 2000 per window, HTTP errors from 400, top statuses and endpoint topics, mean and nearest-rank percentiles |
| History | Three earlier incidents from the same source with human resolution terms |
| Knowledge | Existing retrieve() checks user membership, project, environment and active versions. Up to three hits, similarity threshold 0.25 and 3000 string units |

Each snapshot label is unique within a run. The parent stores scope. References and collection timestamps survive source expiry. Explicit timestamps delimit metric windows. AI_EVIDENCE_BYTES defaults to 9000 with a 2300-byte item limit and 16-item ceiling. The workflow fails closed if a required trigger or incident cannot fit. Missing retrieval is reported separately. A fixed engineering vocabulary reduces arbitrary text to topics, including headings, routes, notes and runbooks. This loses details such as negation and unfamiliar component names. Raw document text, error messages, URLs, credentials and author names are excluded from prompts. Internal IDs for documents are retained for citations. Snapshots, topic tags, report and feedback remain for the incident lifetime and cascade on incident deletion. Reindex and archive can invalidate source links. Original document text is never copied into the investigation.

## Grounding and threat model

Version v1 separates system instructions from delimited untrusted evidence. Python conservatively charges serialized bytes plus framing against AI_MAX_INPUT_TOKENS (16384). AI_MAX_OUTPUT_TOKENS defaults to 2048. The SDK receives no tools. Pydantic and Zod enforce bounded shapes and validate references against this run. Summary and impact are rendered from actual trigger and metric values. Observations select evidence labels only. Hypotheses require measured support and include contrary references, confidence, gaps and verification. Recommendations describe action, priority, benefit, risk, rationale and support. Approval is always required. Empty hypotheses render as inconclusive. Numeric prose, markup, unknown fields, fabricated IDs and tool calls are rejected. Only React text is rendered.

This limits consequences of malicious documents, comments and telemetry. A citation proves an item exists, not that a hypothesis follows logically. Prompt injection, misleading language, incorrect attribution and unsupported qualitative claims remain possible. Never execute recommendations without independent review. No shell, SQL, deployments, resolution or arbitrary network operations are exposed to generation.

## Evaluation

From ai-service run `.venv/bin/python -m pytest -q` and `.venv/bin/python -m tests.investigation_eval`. The deterministic fixture encodes expected answers. Ten cases cover server errors, latency, a pool runbook, timeout, unavailable service, sparse and conflicting observations, irrelevant content, injection and tenant distractors. Ten valid structures and citation sets, five expected hypotheses and five inconclusive outputs passed. Mean observation reference coverage was 95% and median local fixture validation was 0.255 ms. No provider tokens were consumed. Fabricated citations and unauthorized tool output were rejected separately. The SDK uses a mock HTTP transport in tests. Browser verification exercises real tenant scope and vector search with a transient test-provider failure. CI requires no provider credentials.

Only after cost and data approval, run `.venv/bin/python -m tests.investigation_eval --live` with the opted-in Gemini configuration. This submits ten synthetic cases. Review returned prose against the fixtures for unsupported assertions and inappropriate certainty. Matching keywords alone cannot score factual accuracy. Live token usage, provider latency, unsupported claim rate and diagnostic quality remain unmeasured.

## Historical Phase 7 dependency assessment

See the [current dependency review](../release.md#dependency-review) for upgrades and residual issues.

The production npm audit initially counted seven high and three moderate findings, including dependent packages. Upgrading engine.io-client to 6.6.9 removes the outdated nested ws and addresses automatic pong resource exhaustion in Node WebSocket clients. The browser uses native WebSockets. Overrides update Effect to 3.22.1 under Prisma config and semver to 7.8.6 under BullMQ. These paths parse developer-controlled templates and version expressions.

Four high and two moderate remain, with no critical findings. [deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) and inherited @prisma/config and prisma warnings concern recursive config objects in developer tooling. The CLI pins 7.1.5. No user-controlled Prisma configuration is loaded. [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) processes untrusted requests. Body caps, authentication, rate limiting and direct prechecks for telemetry and severity collections reduce exposure to oversized arrays. Review migration to Zod 4.6.6 or later before production. [cron-parser](https://github.com/advisories/GHSA-r9w7-75q6-r884) and its dependent BullMQ concern cron expansion. Workers use server-driven due records without user-supplied cron. The suggested major updates to deepmerge-ts, BullMQ and Zod require separate compatibility work.

## Release operation

Production images exclude tests and fixture providers. The processor validates provider selection and private vector configuration. Compose pins generation off and supplies no Gemini key. A separate reviewed configuration change is required after usage approval. The [release checklist](../release.md) requires a bounded live synthetic request. Measure token reports, actual model identity, latency, missing observations, injection resistance and citation validity before any production claim.
