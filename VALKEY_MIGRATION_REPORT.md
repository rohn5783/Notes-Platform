# Valkey migration report

## Implementation

- Replaced the Redis configuration module and rate-limit store with Valkey-named
  modules while retaining the existing `redis` npm client.
- `VALKEY_URL` is primary. `REDIS_URL` remains a temporary fallback only when
  `VALKEY_URL` is unset, so rollback remains possible during the migration.
- Preserved cache keys and TTLs, PDF buffer caching, catalog caching, auth and
  entitlement cache helpers, rate-limit counters, cooldown keys, and distributed
  locks. The rate-limit Lua script and compare-token lock-release script are
  unchanged.
- Added startup `PING`/`PONG` validation, bounded reconnect backoff, connection
  error handling with URL credential redaction, and the existing process-local
  cache/rate-limit fallback behavior.
- Added an authenticated local Valkey Docker Compose service and opt-in
  integration tests. No MongoDB schemas, payment behavior, authentication
  behavior, or API contracts were changed.

## Local verification

Executed against local `valkey/valkey:9.2.1-alpine`; the test process used the
explicit `VALKEY_TEST_URL` and did not contact Render:

- **66/66 backend tests passed**, including PING/PONG, SET/GET/DEL, TTL expiry,
  PDF cache set/read/invalidation, auth and entitlement cache helpers,
  concurrent Lua rate limiting, one-time claims, distributed lock acquisition
  and release, and starting the Fastify app with its health route.
- `npm.cmd run build` passed (`tsc -p tsconfig.json`).
- The local Valkey container was stopped after the verification run.

The integration test starts the Fastify app with real local Valkey. The complete
production bootstrap (`server.ts`) also requires MongoDB, which was not part of
this Valkey-focused local run. Render connectivity and its specific connection
URL were not tested from this machine. No performance benchmark was run.

## Files changed

- `backend/src/config/valkey.ts` — client setup, URL selection, health check,
  cache helpers, lock scripts, and safe error reporting.
- `backend/src/middleware/valkey-rate-limit.ts` — distributed rate-limit store
  and its Lua counter operation.
- `backend/src/app.ts`, `backend/server.ts` — Valkey middleware wiring and
  startup connection check.
- `backend/src/features/auth/auth.routes.ts`,
  `backend/src/features/buyer/buyer.controller.ts`,
  `backend/src/features/buyer/buyer.routes.ts`,
  `backend/src/features/buyer/notes-download.controller.ts`,
  `backend/src/features/buyer/services/pdf-storage.service.ts`,
  `backend/src/features/buyer/services/watermark.service.ts`,
  `backend/src/features/seller/seller.routes.ts`, and
  `backend/src/middleware/auth.middleware.ts` — updated cache/rate-limit module
  imports and lock helper names; business behavior is preserved.
- `backend/.env.example` — Valkey local configuration and temporary Redis
  rollback fallback example.
- `backend/compose.valkey.yaml` — local authenticated, localhost-only Valkey.
- `backend/test/valkey.test.ts` — fallback unit checks and opt-in local Valkey
  integration coverage.
- `backend/README.md`, `README.md` — local setup and manual Render migration and
  rollback steps.
- `VALKEY_MIGRATION_AUDIT.md` — baseline Redis implementation audit.

## Manual Render rollout

1. In Render, confirm `VALKEY_URL` is set to the Valkey service URL from its
   Connect menu. Prefer the internal URL if the backend and Valkey service are
   in the same region. Render's external connection uses TLS. Keep the URL
   private in Render environment settings.
2. Keep the old Redis service and its `REDIS_URL` available during validation.
   `VALKEY_URL` takes precedence when both variables are set.
3. When ready, manually deploy the backend from Render. Check logs for
   `Connected to Valkey (PING/PONG succeeded)` and verify `/health/live`, PDF
   delivery, catalog reads, rate limits, and checkout lock/idempotency behavior.
4. If rollback is needed, unset `VALKEY_URL` and redeploy while `REDIS_URL` is
   still configured. Remove the old Redis service only after the rollback window
   has ended.

No Render deployment was triggered by this change.
