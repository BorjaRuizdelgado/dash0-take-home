# Design

## Context

`createRateLimiter({limit, windowMs})` wraps `express-rate-limit` with its default `MemoryStore`. The library already accepts a `store` option, so sharing counters is a store swap, not a rewrite. nginx stickiness was ruled out in the previous change.

## Goals / Non-Goals

**Goals:** exact per-key limit across replicas; zero-setup local dev and tests; minimal code.
**Non-Goals:** Redis security/persistence, HA Redis, sliding windows, Redis-backed key store.

## Decisions

**D1. `rate-limit-redis` + `redis` (node-redis v4+).** The library's maintained Redis store. `new RedisStore({ sendCommand: (...args) => client.sendCommand(args) })`. Counters use the library's own fixed-window script, so semantics match the in-memory store (same 2× edge burst caveat, already documented).

**D2. Opt-in via `REDIS_URL`.** An env var, like the other deployment settings (`PORT`, `BODY_LIMIT_BYTES`), not part of `service.json`. Unset → in-memory store, so `make dev`, unit tests and the harness integration test need no Redis. Compose sets it.

**D3. Wiring.** `limiter.ts`: `createRateLimiter({limit, windowMs}, store?)` passes `store` and `passOnStoreError: true` through. `redisStore.ts`: `createRedisStore(url)` creates the client, `await client.connect()`, returns the store (and `close()`). `AppOptions.rateLimit` stays; `AppOptions` gains optional `rateLimitStore`. `index.ts` builds the store before `listen` when `config.redisUrl` is set; a connect failure rejects and the process exits non-zero (fail fast).

**D4. Fail open at runtime.** `passOnStoreError: true` lets requests through when a store call throws. The node-redis client's `error` event is logged as a JSON line (one handler, to avoid an unhandled `error` crash). Rationale: this is a log ingestion service, and dropping logs because the limiter store is down is worse than briefly not limiting. Trade-off: abuse is unthrottled during an outage.

**D5. Compose.** `redis:7-alpine` service, no published port, `api` gets `REDIS_URL=redis://redis:6379` and `depends_on: [redis]`. `api` fails fast if Redis is not reachable at boot, and `restart: unless-stopped` retries it, so a slow Redis start is covered without a healthcheck.

**D6. Tests.** Unit tests stay Redis-free. Cross-replica behaviour is tested by building **two `createApp` instances sharing one store object** (a shared `MemoryStore` passed via `rateLimitStore`): a burst split across the two apps is limited at `limit` total. Fail-open is tested with a store stub whose `increment` rejects → request still `202`. The Redis wiring itself is verified manually with Docker (`make scale N=3 && make harness`).

## Risks / Trade-offs

- [Extra network hop per request] → acceptable for the exercise; Redis is local to the compose network.
- [Fail open during outage] → documented; logged.
- [Redis is a new single point for limiting only] → ingestion keeps working (D4).
- [Secrets in Redis] → the limiter key is the `apiKeyId`, never the raw API key.

## Open Questions

None blocking.
