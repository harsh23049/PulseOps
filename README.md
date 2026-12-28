# PulseOps

AI-Powered API Monitoring & Incident Management Platform.

## Monorepo Structure

```text
pulseops/
├── frontend/           # React + TypeScript + Vite + Tailwind CSS
├── backend/            # Node.js + Express + Prisma + Socket.IO (Modular Monolith)
├── sdk/node/           # Independent TypeScript Node.js/Express SDK (pulseops-node)
├── ai-service/         # Python + FastAPI AI Investigation & RAG Service
├── demo-customer-app/  # External sample Express app for end-to-end testing
├── infrastructure/     # Docker Compose for local PostgreSQL and Redis
└── docs/               # Architecture, API specs, and ADRs
```

## Prerequisites

- Node.js >= 20
- npm >= 10
- Python >= 3.11
- Docker & Docker Compose

## Getting Started

1. **Copy environment variables:**

   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   cp ai-service/.env.example ai-service/.env
   ```

2. **Install JavaScript/TypeScript dependencies:**

   ```bash
   npm install
   ```

3. **Start PostgreSQL and Redis:**

   ```bash
   npm run db:up
   ```

4. **Generate Prisma client:**

   ```bash
   npm --workspace=@pulseops/backend run prisma:generate
   npm -w @pulseops/backend exec -- prisma migrate deploy
   ```

5. **Run frontend, API and worker in development:**

   ```bash
   npm run dev
   ```

6. **Run AI service (in a separate terminal):**
   ```bash
   cd ai-service
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```

## Common Scripts

- `npm run dev` — Start API, worker and frontend concurrently
- `npm run build` — Build SDK, backend, frontend and demo
- `npm run typecheck` — Run TypeScript typechecks across JS/TS workspaces
- `npm run lint` — Run ESLint across the monorepo
- `npm run format` — Format code with Prettier

See [local infrastructure and testing](infrastructure/README.md) for the demo app, test database and worker commands.
