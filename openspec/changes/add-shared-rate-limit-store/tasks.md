# Tasks

Each numbered group is one PR, merged in order. Every PR must leave `make check` green.

## 1. PR 9 – Shared store in the service

- [ ] 1.1 Add `redis` and `rate-limit-redis`; add `src/rate-limit/redisStore.ts` (`createRedisStore(url)`: connect, log client `error` events as JSON, return the store); add `redisUrl` (`REDIS_URL`) to `src/config.ts`
- [ ] 1.2 Extend `createRateLimiter` with an optional `store` and `passOnStoreError: true`; add optional `rateLimitStore` to `AppOptions`; in `src/index.ts` build the Redis store before `listen` when `REDIS_URL` is set (exit non-zero if it cannot connect)
- [ ] 1.3 Tests (no Redis needed): two `createApp` instances sharing one store limit a split burst at `limit` total; a store whose `increment` rejects still yields `202`; existing limiter tests unchanged

## 2. PR 10 – Compose, verification and docs

- [ ] 2.1 `docker-compose.yml`: add `redis:7-alpine`, set `REDIS_URL` and `depends_on` on `api`
- [ ] 2.2 Verify: `make up && make harness` passes; `make scale N=3 && make harness` passes including the burst (accepted count across replicas ≤ limit); stop Redis (`docker compose stop redis`) and confirm requests still `202` with errors logged; `REDIS_URL` pointing at nothing makes the container exit non-zero
- [ ] 2.3 Docs: README (shared limit, `REDIS_URL`); remove the "Rate limit is per replica" and "Harness burst under scale" entries from `docs/known-issues.md`; update README harness sentence about `make scale`
