# PulseOps

Monitor Express APIs, configure telemetry alerts and scheduled uptime checks, and triage incidents with your team. Search engineering documents with local embeddings. Optional Gemini investigations cite collected evidence and support human review. Live generation and deployment remain unverified.

[Demo and SDK guide](docs/product.md) · [Architecture](docs/architecture/system-overview.md) · [Account security](docs/security.md) · [API](docs/api/api-overview.md) · [Release checklist](docs/release.md)

## Release status

PulseOps uses React, TypeScript, TanStack Query and Recharts, Express with Prisma and Socket.IO, PostgreSQL 16, Redis and BullMQ, and FastAPI with ONNX MiniLM and Qdrant. The release stack serves the SPA and API through Caddy on a single HTTPS origin. API and worker share a compiled image and use private S3-compatible storage. Production-mode uptime probes and AI generation are disabled pending separate security and provider gates.

For an isolated production rehearsal, install dependencies and Chrome, then run `sh infrastructure/release/check-local.sh`. This starts new private services and binds localhost:8443. The previous development workflow is unchanged. Run `npm run verify` against the dedicated test setup in [infrastructure](infrastructure/README.md). The SDK is available as a private tarball built with `npm run build:sdk && npm pack -w pulseops-node`. See the [standalone integration](sdk/node/README.md).

[Deployment guide](docs/deployment.md) · [Cost comparison](docs/hosting.md) · [Runbook, restore and scan blockers](docs/operations.md)

## Monorepo Structure

```text
pulseops/
├── frontend/           # React + TypeScript + Vite + Tailwind CSS
├── backend/            # Node.js + Express + Prisma + Socket.IO (Modular Monolith)
├── sdk/node/           # Independent TypeScript Node.js/Express SDK (pulseops-node)
├── ai-service/         # FastAPI document processing and semantic retrieval
├── demo-customer-app/  # External sample Express app for end-to-end testing
├── infrastructure/     # Docker Compose for PostgreSQL, Redis and Qdrant
└── docs/               # Architecture, API specs, and ADRs
```

## Prerequisites

- Node.js >= 20
- npm >= 10
- Python 3.14 (tested on macOS and Linux CI)
- Docker & Docker Compose

## Getting Started

1. **Copy environment variables:**

   ```bash
   cp -n .env.example .env
   cp -n backend/.env.example backend/.env
   cp -n frontend/.env.example frontend/.env
   cp -n ai-service/.env.example ai-service/.env
   ```

   Set strong local secrets and matching database credentials before startup. Set JWT_SECRET and the shared KNOWLEDGE_SECRET before Prisma generation. For mail use the local capture setup in the demo guide.

2. **Install JavaScript/TypeScript dependencies:**

   ```bash
   npm ci
   ```

3. **Start PostgreSQL, Redis and Qdrant:**

   ```bash
   npm run db:up
   ```

4. **Generate Prisma client:**

   ```bash
   npm --workspace=@pulseops/backend run prisma:generate
   npm -w @pulseops/backend exec -- prisma migrate deploy
   ```

5. **Prepare knowledge processing**

   Generate a random 32-byte secret using a password manager. Set the same KNOWLEDGE_SECRET in ignored backend/.env and ai-service/.env. Keep it out of frontend configuration. The API disables knowledge writes without it. FastAPI requires it.

   ```bash
   cd ai-service
   python3.14 -m venv .venv
   .venv/bin/python -m pip install -r requirements-test.txt
   .venv/bin/python download_model.py
   .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```

6. **Run frontend, API and worker from the root in another terminal**

   ```bash
   npm run dev
   ```

   Open a workspace and select Knowledge base. See [ingestion, security and evaluation](docs/architecture/knowledge-base.md).

## Common Scripts

- `npm run dev` — Start API, worker and frontend concurrently
- `npm run build` — Build SDK, backend, frontend and demo
- `npm run typecheck` — Run TypeScript typechecks across JS/TS workspaces
- `npm run lint` — Run ESLint across the monorepo
- `npm run format` — Format code with Prettier

See [local infrastructure and testing](infrastructure/README.md) for the demo app, test database and worker commands.

## Optional incident investigation

Use the local startup instructions above. Apply pending migrations before starting the API and worker with `npm -w @pulseops/backend exec -- prisma migrate deploy`. Update Python dependencies in ai-service with `.venv/bin/python -m pip install -r requirements-test.txt`.

Investigations default off. After approving provider costs and data processing, set AI_INVESTIGATION_ENABLED=true on the API, worker and Python service. Set GEMINI_API_KEY only in the ignored ai-service/.env file. Restart the processes. Open an incident as an owner or admin and select **Run AI Investigation**. Automatic runs require separate workspace opt-in. See [configuration, evaluation and recovery](docs/architecture/investigations.md) and [endpoints](docs/api/investigations.md).
