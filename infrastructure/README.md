# Local services

Follow [first-time setup](../README.md) and keep credentials in ignored environment files. `npm run db:up` starts PostgreSQL 16 and Redis 7.4.7 on loopback. Compose uses separate named volumes. Redis uses AOF every second, noeviction and a PING health check. Changing POSTGRES_PORT or REDIS_PORT requires corresponding backend URLs. Existing containers need recreation to pick up port binding changes. Keep volumes.

Run `npm run dev` for API (4000), worker and React (5173), or start dev:backend, dev:worker and dev:frontend individually. For compiled processes use `npm run build`, then `npm run start:backend` and `npm run start:worker` separately. After five seconds check `npm run diagnostics`. Configure a temporary environment key and matching PULSEOPS_ENVIRONMENT in demo-customer-app/.env and run `npm -w demo-customer-app run dev` after building the SDK. Revoke the key when finished. For FastAPI see the root README.

The backend accepts a redis:// or rediss:// URL with optional encoded username and password. Keep TLS verification enabled. Development defaults to database 0 and tests to 15. The isolated test harness requires local plain TCP Redis for its outage proxy. Provision a separate pulseops_test PostgreSQL database, set backend/.env.test from its example and verify the database name before applying migrations.

```sh
cd backend
node --env-file=.env.test ../node_modules/prisma/build/index.js migrate deploy
cd ..
npm run verify
```

Unset any inherited DATABASE_URL first. CI sets its own test-only URLs. Vitest uses a unique prefix per file. Playwright starts two APIs (4011 and 4013), two workers and Vite (5175). Only the harness can route the fixed public test target to the local fixture (4012). The loopback control listener (4018) uses a random per-run secret. Outages affect only the harness proxy. Shutdown scans and unlinks only generated test-prefix keys. As with earlier phases, browser test records can remain in pulseops_test. Use a dedicated test instance with no other scheduled work.

See [queues and recovery](../docs/architecture/distributed-workers.md) and [local benchmarks](../docs/architecture/performance.md).
