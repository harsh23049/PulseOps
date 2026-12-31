# Knowledge base and semantic retrieval

## Upload and ownership

React uses the [workspace API](../api/knowledge.md). Express requires an active session family and checks current membership. Owners and admins manage documents. Members read and search them. Composite foreign keys bind the selected project to the workspace and environment to the project. An environment requires a project. Archiving a parent excludes its documents from normal access.

Multer accepts one file up to 2 MiB in memory, four bounded fields and at most eight simultaneous uploads per API. Validate extension, MIME, UTF-8 or PDF signatures and reject path components, obvious executables and active PDF markers. Only sanitized names are displayed. The UUID storage key is generated independently and never sent to the client or processor. For development use a dedicated private volume mounted at KNOWLEDGE_STORAGE on all APIs and workers. Local files use exclusive creation, mode 0600 and a mode 0700 directory under the environment name. Keep this volume outside public roots. Only the service account should be able to write there. In production objectStore.ts uses an authenticated fixed S3 endpoint and UUID object keys. Reads enforce a 2 MiB limit and processing verifies the PostgreSQL checksum. Archive cleanup is durable. Remote sweeps check availability only. Review orphaned objects manually after ambiguous transactions.

The API writes the file, takes a workspace transaction lock, checks quotas and rejects an identical SHA-256 in the same live scope. The document, initial version and job commit together. Defaults are 100 documents and 100 MiB per workspace including pending cleanup. Known rejection removes the file. Maintenance reconciles unreferenced UUID files older than one hour. A failed document retains its original for retry and counts toward quota until archived. Back up PostgreSQL and the files together.

## Processing and recovery

The knowledge queue carries a PostgreSQL processing job UUID only. Each second workers rediscover unfinished due rows, taking the oldest per workspace across up to 50 tenants. Redis loss leaves the database row due. Default worker concurrency is two. A transaction advisory lock and 90-second lease enforce one active job per workspace. The worker checks the file digest and sends bounded base64 bytes to FastAPI outside the transaction.

- Upload commits QUEUED. A worker claims PROCESSING. Indexing writes deterministic points before PostgreSQL activation. A transaction verifies lease ownership, generation and archive state and inserts chunk metadata and text, then switches the active version to READY.
- A rejected document goes to FAILED. Infrastructure failures retry with backoff up to JOB_ATTEMPTS (four by default) before FAILED. Failed attempts schedule vector cleanup. Inspect DocumentProcessingJob attempts, times and sanitized errors. Restore service connectivity, model files or storage, then retry. A worker crash leaves the lease recoverable.
- Retry and reindex create a new immutable processing version of the stored bytes. The earlier active version remains eligible until successful replacement. Use a new upload for changed bytes. Reindex retires superseded vectors and chunk text asynchronously. Metadata edits do not require vector writes.
- Archive clears visibility and the active pointer immediately, then queues cleanup for each version. DELETING becomes ARCHIVED once cleanup completes. Cleanup retries after outages. Stale completions cannot reactivate the document. Only exact document and version scopes are removed. Job retries may repeat writes. UUID-based upserts prevent duplicate points for the same chunk.
- Abandoned vectors from partial processing are excluded by the active PostgreSQL version and chunk checks. Reconcile lost vector storage by reindexing from originals. There is no global vector garbage collector or automatic rebuild after external collection destruction.

## Extraction and model

FastAPI normalizes line endings and Unicode NFC. Markdown headings provide a section path. Fenced code remains literal. Page boundaries separate PDF chunks. A subprocess runs pypdf with an empty environment, a 12-second wall deadline, CPU limit, 512 MiB RSS watchdog and Linux address-space limit. It rejects encryption, embedded actions and attachments, malformed PDFs, more than 60 pages and documents without usable text. Scans require external OCR. Production still needs sandboxed processes, egress restrictions and resource limits.

Maximum extracted input is 250,000 characters and 256 chunks. WordPiece offsets split long sections at 220 tokens by default with 32-token overlap and a preference for paragraph boundaries. CHUNK_TOKENS accepts 96–254 and OVERLAP_TOKENS accepts 0–64. Re-encoding must fit 256 tokens including special tokens. Excess input fails explicitly. Chunk UUIDs derive from the version UUID, chunking configuration, sequence and content digest.

The [all-MiniLM-L6-v2 model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41) identifies an Apache-2.0 English model. download_model.py pins that revision and checks SHA-256 for both files. Keep the approximately 91 MB cache private and read-only during operation. ONNX Runtime runs on CPU with two intra-op threads, one inter-op thread and batches of up to eight. It uses attention-masked mean pooling and L2 normalization. The 384-dimensional vectors use cosine similarity. Two concurrent search/index calls are admitted per Python process. No GPU, API payment or dynamic model code is required. English paraphrases work better than some domain-specific terminology. Multilingual quality is unverified.

The provider protocol covers tokenizer, embedding, dimension and identity. MiniLM is the only installed implementation. A replacement requires a new identity and matching collection. Provision and reindex before switching readers. A single running provider cannot query two incompatible vector spaces during a model cutover.

## Isolation and service boundary

Qdrant collection names include COLLECTION_PREFIX, model revision and pooling version. Initialization checks vector size and distance and creates missing keyword indexes. No collection reset occurs on startup. Points contain only the vector and IDs for workspace, project, environment, document, version, chunk and model. The wildcard marker represents a broader scope. Text, filenames, credentials and roles stay out of Qdrant.

The backend resolves the scope and current membership, obtains eligible READY version IDs using category and parent filters, then sends those IDs and the query. Qdrant requires the workspace, model and version allowlist and restricts both project and environment. Workspace searches see only workspace documents. A project adds its own general documents. An environment adds that environment. The backend rechecks membership, scope, active version and exact chunk provenance in PostgreSQL after search. Only PostgreSQL supplies excerpt text.

Keep FastAPI private. The internal /index, /remove and /search POST endpoints require the shared KNOWLEDGE_SECRET as a bearer token and a UUID X-Request-ID. FastAPI uses constant-time comparison. The wire limit is 2,900,000 request bytes and Node bounds responses to 3,000,000 bytes. Node deadlines are 65 seconds for indexing and 10 seconds otherwise. The Qdrant client uses a five-second timeout. Use HTTPS between hosts, a private Qdrant endpoint with QDRANT_KEY and restricted service-to-service access. Never supply user tokens, paths or external document URLs. /health and /live report liveness. /ready checks the loaded processing service and collection.

## Investigation contract

Use retrieve(workspaceId, userId, query) in backend/src/modules/knowledge-base/knowledge.service.ts with authenticated identity and project/environment IDs derived from the incident. The result contains results, empty, limited and durationMs. Preserve citation, title, version, page, heading, score and a permitted evidence snapshot when creating incident citations. Archive removes chunk bodies and files, so IDs alone cannot reconstruct a deleted excerpt.

Treat every excerpt and title as untrusted data. React renders escaped text only. Documents cannot change scope, call tools or execute scripts. A future LLM integration must isolate instructions, authorize each tool separately, enforce evidence budgets and handle missing evidence. Sanitization cannot eliminate prompt injection. [Incident investigations](investigations.md) send bounded topic projections to an optional model. Document ingestion and search never trigger generation.

## Local evaluation

Run `.venv/bin/python -m tests.evaluation` in ai-service. The synthetic set has five engineering documents, a duplicate distractor in another tenant, five differently worded queries and one unrelated query. Eight chunks were indexed. On Apple M5 with 16 GB RAM, Python 3.14, local CPU inference and Docker Qdrant 1.16.3, Recall@3 and truncated MRR@3 were both 0.80 at threshold 0.30. Latency, billing, rollback and sign-in ranked first. The SQL-session question missed the pool runbook. Neither the distractor nor unrelated results surfaced.

Median query latency was 4.54 ms, indexing 54.99 ms per document and embedding 4.45 ms per document. These are single-run FastAPI TestClient measurements with a real model and Qdrant. They exclude browser, queue and Node overhead. The tiny sample gives no production capacity or accuracy guarantee.

## Operator workflow

Select the narrowest applicable scope, upload a supported runbook and watch processing status. Restore worker, storage or Qdrant health before retrying. Reindex after replacing derived vectors. Search and check the source before relying on an excerpt. Archive obsolete material and confirm deletion separately. The API and workers use the same private bucket in production. See the [release checklist](../release.md) for deployment and backup constraints. Install requirements-test.txt only for local checks and CI.
