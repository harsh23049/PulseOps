# PulseOps walkthrough

Start with the [quick start](../README.md#getting-started). Use a disposable local installation and a local SMTP capture service on loopback. Configure the three example SMTP values in backend/.env on both API and worker. Keep SMTP credentials unset for this fixture. Never point a demo at a customer project.

## From signup to a connected service

1. Register a synthetic user. In Account request verification, then open the captured link in the same signed-in browser. Set incident and investigation preferences. Create a workspace called Demo only. Invite a second verified test account from Members. Accept from its notifications. Try read-only access before promoting it.
2. Create a project named Demo payments. Open Manage and choose DEVELOPMENT. Create a short-lived key. Copy it once directly to the monitored service's ignored environment. A lost key requires replacement and revocation.
3. For an independent Express application, build the unpublished SDK from the repository root with `npm run build:sdk` and `npm pack --workspace=pulseops-node`. Install the resulting archive in that application with `npm install /absolute/path/to/pulseops-node-0.1.0.tgz`. Mount before customer routes.

```js
const pulse = require('pulseops-node')
pulse.init({ apiKey: process.env.PULSEOPS_API_KEY, endpoint: 'http://localhost:4000' })
app.use(pulse.requestMiddleware())
```

Use the API origin reachable by the service. Never expose keys in Vite or browser code. The SDK batches completed requests. It excludes bodies, query strings, cookies and authorization headers. Use route templates and avoid secrets in paths. Only the API key determines ingestion scope.

## Local demonstration

The sample already uses the workspace SDK. Set PULSEOPS_API_KEY in ignored demo-customer-app/.env, PULSEOPS_ENDPOINT to http://localhost:4000, PULSEOPS_ENVIRONMENT to DEVELOPMENT and PORT to 5050. Run `npm run build:sdk && npm -w demo-customer-app run dev`. Confirm this is the only app listening on 5050. In a separate shell define a bounded traffic generator.

```sh
demo_requests() {
  for round in 1 2 3 4 5 6; do
    for sample in 1 2 3 4 5 6; do
      curl --max-time 4 -sS -o /dev/null -w '%{http_code} ' "http://127.0.0.1:5050/api/$1"
    done
    sleep 1
  done
}
demo_requests users
curl -sS 'http://127.0.0.1:5050/api/slow?delayMs=750'
```

- Wait for flush and choose Check now. Inspect the route, latency and request totals. Under Alerts create an error count rule above 5 with a five-second window, five-second frequency and five minimum samples. Run `demo_requests error`. Expect HTTP 500. If the evaluation missed a complete window, repeat once and inspect evaluation history.
- Open the automatically created incident via notifications. Assign and acknowledge it. Upload a Markdown runbook scoped to this project describing a payment gateway timeout, upstream pool exhaustion checks and rollback verification. Wait for indexing. Search for payment timeout and inspect the cited passage.
- Open the investigation panel. With no approved provider, demonstrate the configuration message. With an approved configuration, request one investigation and compare citations, contrary evidence and missing observations before recording human feedback.
- Run `demo_requests users` twice to fill a fresh evaluation window. Observe recovery separately from manual resolution. Add resolution notes and resolve. For downtime and recovery use the controlled Playwright target. Localhost is deliberately blocked in normal uptime checks.
- Revoke the demo key, disable rules and checks, archive demo documents and stop the sample. Remove only the dedicated demo credentials. Do not delete shared storage.

## Troubleshooting and verification

- No events? Check the selected environment, key expiry, service clock, reachable API origin, batch delay and SDK warnings. Missing samples cannot establish health.
- Delayed alert, mail or indexing? Check API readiness and `npm run diagnostics`, Redis, worker heartbeats and scheduler flags. Verify shared storage, matching KNOWLEDGE_SECRET and Python /ready. Retry indexing after restoring Qdrant. Recheck membership after a 403. Sign in again after session revocation. Wait for throttles to expire.
- Follow [test isolation](../infrastructure/README.md) first. Use a dedicated pulseops_test, Redis DB 15 and local Qdrant. Apply the test migration from backend with inherited DATABASE_URL unset using `node --env-file=.env.test ../node_modules/prisma/build/index.js migrate deploy`. Confirm the actual database name before testing. Install Chrome with `npx playwright install chrome`. Run `npm run verify`. Two Playwright launches isolate shared auth limits. They use real servers, a private SMTP inbox and synthetic provider responses.
- In ai-service install requirements-test.txt, cache the model, then run `.venv/bin/ruff check app tests download_model.py`, `.venv/bin/ruff format --check app tests download_model.py`, `.venv/bin/python -m pytest -q`, `.venv/bin/python -m tests.evaluation` and `.venv/bin/python -m tests.investigation_eval`. Keep live calls off in CI.
