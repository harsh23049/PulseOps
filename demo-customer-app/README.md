# PulseOps Demo Customer App

A sample Express.js application wired with the local `pulseops-node` workspace SDK to exercise the real SDK-to-backend telemetry ingestion pipeline.

## Setup

1. Start PostgreSQL and the PulseOps backend (`npm run dev:backend` from the repository root).
2. In the PulseOps web UI, create a workspace and project, select an environment (e.g. `DEVELOPMENT`), and generate a project API key (`po_live_...`).
3. Copy `.env.example` to `.env` inside `demo-customer-app/` and set `PULSEOPS_API_KEY`:

```bash
cp demo-customer-app/.env.example demo-customer-app/.env
```

4. Build the SDK (from repository root):

```bash
npm run build:sdk
```

5. Start the demo app:

```bash
npm --workspace=demo-customer-app run dev
```

## Generating Traffic

```bash
# Normal traffic
curl http://localhost:5050/api/users
curl http://localhost:5050/api/users/42
curl -X POST http://localhost:5050/api/orders -H "Content-Type: application/json" -d '{"item":"pro-plan"}'

# Slow request (latency metrics)
curl "http://localhost:5050/api/slow?delayMs=600"

# Controlled 500 error (error rate & recent errors)
curl http://localhost:5050/api/error

# Excluded health check (not reported to PulseOps)
curl http://localhost:5050/health
```

If the PulseOps backend is stopped while requests hit the demo app, the demo app continues serving all responses normally while the SDK retries and drops batches safely without crashing.
