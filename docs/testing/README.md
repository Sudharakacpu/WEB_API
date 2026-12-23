# Test register

- Unit tests cover strict input validation, time-window constraints, JSON-safe numeric serialization, ETag stability, and the OpenAPI contract.
- Jest unit tests run via `npm run check`; Node 24's test runner with Supertest runs the PostgreSQL integration tests, covering authentication, jurisdiction enforcement, paginated readings, device-only ingestion, `Location`, exact retry handling, and cross-installation denial.
- GitHub Actions starts an isolated PostgreSQL service, applies migrations, seeds fixtures, runs both test groups, and exports the OpenAPI document.

Run the unit checks with `npm run check`. Run database integration checks only against a disposable migrated test database with `npm run test:integration`.
