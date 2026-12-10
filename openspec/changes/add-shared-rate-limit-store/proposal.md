# Proposal

## Why

The per-key rate limit is held in each replica's memory, so under `make scale N=3` a key can send up to 3× the configured limit. Making nginx pin a key to one replica was tried in `add-auth-rate-limiting` and does not work (`hash` + `server … resolve` still rotates replicas on nginx 1.27.5). A shared counter store fixes this without depending on load balancer behaviour.

## What Changes

- Add an optional Redis-backed store for the existing `express-rate-limit` limiter (`rate-limit-redis` + `redis` client). When `REDIS_URL` is set, all replicas share one counter per API key; when unset, the limiter keeps using its in-memory store (so `make dev` and unit tests need nothing extra).
- Add a `redis` service to `docker-compose.yml`, set `REDIS_URL` on `api`, and make `api` depend on it.
- Redis outages fail open: requests are allowed and the error is logged, so a cache problem does not stop log ingestion.
- Harness: the burst scenario must pass under `make scale N=3`.
- Docs: remove the per-replica caveats from `docs/known-issues.md` and the README.
- Out of scope: Redis auth/TLS/persistence, a Redis-backed `KeyStore`, per-key limits, sliding-window algorithm, nginx changes.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `rate-limiting`: the limit becomes exact across replicas when a shared store is configured; adds `REDIS_URL` configuration and failure behaviour.

## Impact

- Code: `src/rate-limit/limiter.ts` (optional `store`, `passOnStoreError`), new `src/rate-limit/redisStore.ts`, `src/app.ts` (option passthrough), `src/index.ts` (connect before listening), `src/config.ts` (`REDIS_URL`).
- Files: `docker-compose.yml`, `README.md`, `docs/known-issues.md`.
- Dependencies: runtime `redis`, `rate-limit-redis`.
- Delivery: two small PRs.
