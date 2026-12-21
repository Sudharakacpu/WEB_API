# SLSEA Real-Time Solar Generation API

Node.js and Express REST API for solar generation data.

## Run locally

```bash
npm install
npm run seed
npm start
```

The API runs on `http://localhost:3000`.

- Swagger UI: `/docs`
- OpenAPI JSON: `/openapi.json`
- API root: `/api/v1`

## Demo credentials

- National read user: `X-API-Key: national-demo-key`
- Province read user: `X-API-Key: province-demo-key`
- District read user: `X-API-Key: district-demo-key`
- Device key for installation 1: `X-Device-Key: device-0001-secret`

Write operations use HTTP PUT, DELETE and POST on the appropriate resources. Reading ingestion requires the installation's device key.
# WEB_API
