# SLSEA Real-Time Solar Generation API

REST API built with Node.js 24, Express 5, PostgreSQL, Prisma 7, Zod, JWT, and OpenAPI 3.0. It provides jurisdiction-scoped operational and historical solar-generation data.

## Quick start

Prerequisites: Node.js 24 and PostgreSQL 16 running locally.

Keep an existing `.env` file. Create it from the example only when it is absent, then set a random `JWT_SECRET` (at least 32 characters) and change all demo credentials.

PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run dev
```

macOS/Linux: install and start PostgreSQL 16 with your package manager, then create a local `solar` database and login matching `DATABASE_URL` in `.env.example`. For Homebrew:

```sh
brew install postgresql@16
brew services start postgresql@16
psql postgres -c "CREATE ROLE solar WITH LOGIN PASSWORD 'solar';"
createdb -O solar solar
```

Then run:

```sh
test -f .env || cp .env.example .env
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

- Swagger UI: `http://localhost:3000/api-docs/`
- OpenAPI JSON: `http://localhost:3000/openapi.json`
- API base: `http://localhost:3000/api/v1`
- Liveness/readiness: `/healthz`, `/readyz`

See [deployment and operations](./docs/deployment.md) for local database setup, credentials, testing, and production guidance. API semantics are described in [API design](./docs/api-design.md) and [data model](./docs/data-model.md).

## Seed dataset

The repeatable seed creates 9 provinces, 25 districts, 25 substations, 200 installations, and 134,400 synthetic readings (one week at 15-minute intervals). Seeded account passwords and the device secret come from `SEED_*` environment values; existing credentials and data are preserved on reruns.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express with Node watch mode |
| `npm start` | Start the configured API server |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:migrate` | Apply committed migrations |
| `npm run db:seed` | Add or preserve demonstration data |
| `npm run check` | Run unit tests |
| `npm run test:integration` | Run PostgreSQL HTTP/security tests |
| `npm run docs:export` | Export the current OpenAPI definition |
