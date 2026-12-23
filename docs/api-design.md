# API design and security

All API routes are under `/api/v1` and exchange JSON. User clients obtain short-lived JWTs from `/auth/user-tokens`; installations obtain device JWTs from `/auth/device-tokens`. User and device tokens carry different token kinds and cannot be substituted for each other.

National, province, and district readers have read-only access. The scope filter is applied in the database query before records, collections, history totals, or summaries are returned. Metadata administrators can manage geographic/asset metadata using conditional `If-Match` updates; they cannot access telemetry or ingest readings. Device tokens can create readings only for the installation encoded in the token.

Reading creation returns `201 Created` and a `Location` header. Exact retries for the same installation, timestamp, and measurement values return the already-created resource; a duplicate timestamp with different values is a `409 Conflict`. A database trigger rejects updates and deletes to the time series. Installation metadata is deactivated rather than deleted, preserving readings and jurisdiction history.

Reading collections support `page`, `limit` (maximum 500), `from`, `to`, `sort`, and geographic filters. The result includes a total count and `next`/`previous` links. Retrievals use representation ETags and return an empty `304 Not Modified` when `If-None-Match` matches. Admin metadata updates require an ETag in `If-Match`; absent preconditions return 428 and stale versions return 412.

All API errors use `{ code, message, detail, requestId }`. API resource writes require a valid user role or installation device token; health routes expose only process/database health.
