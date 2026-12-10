# Tasks

Each numbered group is one PR, stacked in order on the plan-update PR. Every PR must leave `make check` green.

## 1. PR – Shared store in the service

- [x] 1.1 Add `rate-limit-redis`; add `src/api/rate-limit/redisStore.ts` (`createRedisStore(client)`: a `RedisStore` over the given `ioredis` client's `call`; does not connect or close it)
- [ ] 1.2 Extend `createRateLimiter` with an optional `store`, `passOnStoreError: true` and a JSON `logger` (via `shared/log`); add optional `rateLimitStore` to `AppOptions`; in `src/api/index.ts`, when `REDIS_URL` is set, wait for the shared `ioredis` client to be ready (with a timeout) before building the store and listening, and exit non-zero with a JSON error if it cannot connect
- [ ] 1.3 Tests: two `createApp` instances sharing one counter limit a split burst at `limit` total; a store whose `increment` rejects still yields `202` and logs a JSON error; existing limiter tests unchanged; a `REDIS_URL`-gated integration test checks the split burst against real Redis with two `createRedisStore` instances

## 2. PR – Verification and docs

- [ ] 2.1 `docker-compose.yml`: confirm `api` already sets `REDIS_URL` and depends on a healthy `redis`; change only if something is missing
- [ ] 2.2 Verify: `make up && make harness` passes; `make scale N=3 && make harness` passes including the burst (accepted count across replicas ≤ limit); stop Redis (`docker compose stop redis`) and confirm requests get `503` (not `429`/`500`) with limiter errors logged as JSON; `REDIS_URL` pointing at nothing makes the container exit non-zero
- [ ] 2.3 Docs: README rate limiting section (shared limit when `REDIS_URL` is set) and the `REDIS_URL` row in the config table; remove the "Rate limit is per replica" and "Harness burst under scale" entries from `docs/known-issues.md`; update the README harness sentence about `make scale`
