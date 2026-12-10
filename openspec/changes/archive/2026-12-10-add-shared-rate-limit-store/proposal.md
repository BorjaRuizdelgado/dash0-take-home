# Proposal

## Why

The per-key rate limit is held in each replica's memory, so under `make scale N=3` a key can send up to 3× the configured limit. Making nginx pin a key to one replica was tried in `add-auth-rate-limiting` and does not work (`hash` + `server … resolve` still rotates replicas on nginx 1.27.5). A shared counter store fixes this without depending on load balancer behaviour.

Since this change was first written, `add-queue-worker` added Redis to the stack: `REDIS_URL` already turns on queue mode, the API already holds an `ioredis` client, and compose already runs `redis`. This change reuses all of that.

## What Changes

- Add a Redis-backed store for the existing `express-rate-limit` limiter (`rate-limit-redis`), built on the API's existing `ioredis` client. When `REDIS_URL` is set (queue mode), all replicas share one counter per API key. When it is unset, the limiter keeps its in-memory store, so `make dev` and unit tests need nothing extra.
- When `REDIS_URL` is set, the API waits for Redis before it starts listening and exits non-zero if Redis is unreachable.
- Redis errors while running fail open in the limiter: the request goes through and the error is logged as a JSON line. Because the queue uses the same Redis, the client then gets the queue's `503`, not a `500` from the limiter.
- Compose: no new service; `api` already has `REDIS_URL` and depends on a healthy `redis`.
- Harness: the burst scenario must pass under `make scale N=3`.
- Docs: remove the per-replica caveats from `docs/known-issues.md` and the README.
- Out of scope: Redis auth/TLS/persistence, a separate Redis for limiting, a Redis-backed `KeyStore`, per-key limits, sliding-window algorithm, nginx changes.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `rate-limiting`: when Redis is configured, the limit is enforced across all replicas, not per replica; adds startup and failure behaviour.

## Impact

- Code: `src/api/rate-limit/limiter.ts` (optional `store`, `passOnStoreError`, JSON logger), new `src/api/rate-limit/redisStore.ts`, `src/api/app.ts` (option passthrough), `src/api/index.ts` (wait for Redis before listening, share the client).
- Files: `README.md`, `docs/known-issues.md`.
- Dependencies: runtime `rate-limit-redis` (no new Redis client).
- Delivery: three stacked PRs (this plan update, service code, verification and docs).
