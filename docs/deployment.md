# Deployment and operations

## Local development

Node.js 24 and PostgreSQL 16 are required. Keep any existing `.env`; create it from `.env.example` only when it does not exist. Set a random `JWT_SECRET` of at least 32 characters and replace the demo account passwords and device secret before using the service.

Install and start PostgreSQL using your operating system's package manager. On macOS with Homebrew:

```sh
brew install postgresql@16
brew services start postgresql@16
psql postgres -c "CREATE ROLE solar WITH LOGIN PASSWORD 'solar';"
createdb -O solar solar
```

The example connection URL expects a local `solar` database and a `solar` login. For other operating systems, create a PostgreSQL role and database matching `DATABASE_URL` in `.env`.

PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run dev
```

macOS/Linux:

```sh
test -f .env || cp .env.example .env
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The API listens on port 3000. Swagger UI is `/api-docs/`, the live OpenAPI document is `/openapi.json`, liveness is `/healthz`, and database readiness is `/readyz`.

Do not use the example passwords or a checked-in secret in a public deployment. Configure TLS at a trusted reverse proxy or hosting platform, restrict network access to PostgreSQL, and provide database backups, monitoring, and secret rotation.

## Seed accounts

The repeatable seed creates `national-reader`, `western-reader`, `colombo-reader`, and `metadata-admin`, plus 200 installations. Their initial secrets are supplied by `SEED_NATIONAL_PASSWORD`, `SEED_PROVINCE_PASSWORD`, `SEED_DISTRICT_PASSWORD`, `SEED_ADMIN_PASSWORD`, and `SEED_DEVICE_SECRET`. Existing records and credentials are preserved by seed reruns.

The seeded device secret is shared across generated installations for demo convenience; do not use that arrangement in production. Provision unique device secrets through a trusted operator workflow.

## Integration tests

Integration tests run against a separate PostgreSQL database and the committed migration. They perform a reading ingestion test, which adds a test row that remains immutable. Never run these tests against production or a database containing data that must not receive test records.

```sh
npm run db:generate
npm run db:migrate
npm run db:seed
npm run test:integration
```

The process-local rate limiter must be replaced with a shared store or edge gateway when deploying multiple API replicas. Offset pagination is appropriate for the coursework dataset; a high-volume deployment should consider cursor-based pagination. Daily energy is derived from observed cumulative meter readings and should be interpreted with the coverage/freshness fields.
