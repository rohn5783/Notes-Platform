# Valkey Migration Audit

**Audit date:** 2026-12-04
**Scope:** Existing Notes Platform backend, Redis usage, deployment configuration, and tests. No Redis or application implementation was changed during this audit.

## Current architecture

- The backend uses the redis npm package at **6.3.0** (backend/package.json and lockfile). The application creates one lazy singleton client in backend/src/config/redis.ts.
- REDIS_URL is the only connection variable today. It accepts local redis:// or provider URLs; managed TLS URLs are documented as rediss://.
- The client uses a 5-second connect timeout, 30-second ping interval, and a reconnect delay capped at 5 seconds. One shared connect promise prevents overlapping initial connects. Redis errors are logged without printing the URL.
- Redis is optional at startup. backend/server.ts starts MongoDB as required, starts Redis connection in the background, then listens. Redis helpers catch failures and generally fall back to the database, process memory, or fail-open behavior described below.
- Production backend is a Render Node service; frontend is on Vercel. There is no checked-in Docker Compose or Redis/Valkey deployment file. backend/.env.example, backend/README.md, and the root README.md document Redis configuration.

## Redis-dependent modules and behavior

| File/module | Behavior and data | TTL / fallback |
| --- | --- | --- |
| backend/src/config/redis.ts | Shared client; JSON/string/binary get/set; key/prefix deletion; one-time claim; distributed lock; atomic token-checked lock release | Helpers swallow/log cache errors. No URL means no shared store. |
| backend/src/middleware/redis-rate-limit.ts | Fastify global and route rate limits. Lua INCR + PTTL + PEXPIRE atomically maintains fixed-window counters. | Process-local Map fallback, bounded to 10,000 keys; limits are no longer shared across instances. |
| backend/src/middleware/auth.middleware.ts | Caches user auth snapshot by user ID. JWT is still verified; tokenVersion is checked; cache miss reads MongoDB. | 60 seconds. Redis miss/failure falls back to MongoDB; MongoDB failure returns 503. Cache invalidation is called from auth/profile changes. |
| backend/src/features/buyer/buyer.controller.ts | Published catalog JSON, checkout lock, webhook deduplication/cooldown claim, entitlement warm-up/invalidation. | Catalog: process L1 15 seconds and shared cache 120 seconds; local L1 and MongoDB fallback. Checkout lock TTL 10 seconds and 12 retries. Cooldown/dedup claims use TTLs, including a 24-hour claim. |
| backend/src/features/buyer/notes-download.controller.ts | Buyer-note entitlement cache; checks owner or cached entitlement, otherwise checks Order.exists. | 300 seconds. Full refund invalidates the buyer-note key. Watermarked response remains buyer-specific. |
| backend/src/features/buyer/services/pdf-storage.service.ts | Raw note/demo PDF binary L2 cache, prefix invalidation, warm-up. | Process L1 15 minutes/48 MiB total/10 MiB per item; shared cache 30 minutes/10 MiB per item. If shared cache is unavailable, fetch from storage. Concurrent same-process fetches are deduplicated. |
| backend/src/features/buyer/services/watermark.service.ts | Per-buyer watermarked PDF binary L2 cache and note-prefix invalidation. Key includes a SHA-256 of note/version/buyer ID/email. | Process L1 10 minutes/48 MiB total/12 MiB per item; shared cache 10 minutes/10 MiB per item. Cache is consulted only after API authentication and entitlement checks. |

deleteCacheKeys is currently an unused helper. claimOnceKey is used by payment webhook deduplication and order reconciliation. There is no Redis Pub/Sub, transaction/MULTI, MGET/MSET, DECR, or EVALSHA usage. Commands found in active paths are GET, SET with EX, NX, and/or PX, DEL, SCAN, EVAL, INCR, PTTL, and PEXPIRE. Binary PDF values use node-redis RESP_TYPES.BLOB_STRING mapping to Buffer.

## Authorization and data-integrity review

- Redis does not contain the authoritative user, order, or note records. MongoDB and verified JWT claims remain the source of truth.
- The offline PDF endpoint runs authentication, resolves the note, then checks seller ownership or buyer entitlement before reading/generating a buyer-specific watermarked PDF. The raw and watermarked PDF cache keys differ; a cached PDF buffer alone does not grant access.
- A positive entitlement cache entry is trusted for up to 300 seconds. Full refund handling invalidates this entry; if invalidation fails, the existing TTL can delay revocation. This is existing behavior and should be tested explicitly during migration.
- claimOnceKey currently returns success when Redis is unavailable. Checkout lock acquisition returns the bypass marker when Redis is unavailable, and the caller proceeds. These are existing fail-open semantics; a Valkey migration should preserve behavior unless a separate payment/concurrency change is approved. Database-level idempotency remains important.
- Existing backend/test/offline-download.test.ts checks unauthorized requests get 401/403 and completed buyers get watermarked inline PDF responses. backend/test/optimization-security.test.ts tests raw PDF process-cache deduplication/warm-up/invalidation. These tests do not run against Redis/Valkey or prove that a cached entitlement cannot survive failed invalidation.

## Compatibility assessment

Valkey is a strong fit for the current command surface: it speaks RESP, supports existing Redis clients, and documents compatible Redis Lua scripting. The redis package can therefore remain in place; the server is what changes. The used commands and options are standard Valkey/Redis operations. No Redis module, custom command, Pub/Sub protocol, or transaction behavior was found.

Items that still require verification against the chosen hosted Valkey provider:

1. rediss:// TLS, username/password authentication, and any provider-specific TLS SNI requirements.
2. Lua EVAL and the nested redis.call scripts for rate-limit increment and lock release.
3. RESP binary string responses and node-redis withTypeMapping behavior for PDFs.
4. Provider memory/eviction limits. The app may place multiple PDF entries in shared cache; each PDF is capped, but aggregate Valkey usage is provider-limited.
5. Whether provider scale-to-zero/sleep behavior is acceptable for a production API. The app currently tolerates unavailable Redis by using fallbacks, but the first request after idle may incur latency or lose cross-instance rate-limit/lock coordination.

No direct Redis-specific automated tests exist. Existing tests mostly rely on the optional Redis connection being absent and exercise process-local behavior. Provider-backed integration coverage is required before claiming full production compatibility.

## Files likely to change

- backend/src/config/redis.ts: use VALKEY_URL as primary and an explicit temporary REDIS_URL fallback; name-neutral connection/logging helpers; preserve current commands, reconnect, TLS URL handling, and binary mapping.
- backend/src/middleware/redis-rate-limit.ts: rename Redis-specific store types/logging to Valkey-neutral names while preserving Lua and local fallback semantics.
- backend/server.ts: report Valkey connection status without making the optional dependency block startup.
- backend/.env.example, backend/README.md, root README.md: document VALKEY_URL, local Valkey, Render configuration, and rollback precedence.
- Tests under backend/test/: add an optional real Valkey integration suite plus authorization/cache-failure coverage. Existing PDF and auth tests remain in place.
- Docker Compose: none exists. If added, it should be optional local-development support only; production remains on Render and no persistent cache volume is required by the current design.

## Migration strategy

1. Keep the node-redis 6.3.0 client and all cache keys/TTLs. Add VALKEY_URL as the primary configuration, with REDIS_URL as a documented temporary rollback fallback only when VALKEY_URL is unset.
2. Point local development at a local Valkey endpoint and production at a provider-issued TLS URL. Do not copy secrets into files or logs.
3. Add tests for standard commands, Lua operations, TTL, binary cache, invalidation, reconnect/failure fallback, rate limiting, locks, and purchase authorization with cached PDFs.
4. Run unit/build checks locally. Run integration checks only when a real Valkey endpoint is explicitly configured; report unavailable infrastructure rather than substitute a mock for that integration.
5. Deploy the backend to Render with VALKEY_URL; keep the old Redis instance and REDIS_URL configured for rollback. Verify connection and application behavior in Render logs before removing Redis.
6. Do not enable persistence for cache data by default. The current cache entries are rebuildable; retain provider backups only if required operationally, not as the source of payment or authorization truth.

## Phase 1 conclusion

The existing implementation is largely Valkey-compatible without replacing the client or changing application architecture. The main code work is connection/configuration naming, documentation, and tests. The most important risks are provider-specific TLS behavior, absent real-store tests, and existing fail-open checkout/deduplication behavior when the cache service is unavailable.
