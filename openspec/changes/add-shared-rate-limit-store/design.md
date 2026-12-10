# Design

## Context

`createRateLimiter({limit, windowMs})` wraps `express-rate-limit` with its default `MemoryStore`. The library already accepts a `store` option, so sharing counters means swapping the store, not rewriting the limiter. nginx stickiness was ruled out in the previous change.

Queue mode (`add-queue-worker`) already gives the API an `ioredis` client on `REDIS_URL` (`enableOfflineQueue: false`, so commands fail fast while Redis is down), and compose already runs `redis:7-alpine` with a healthcheck.

## Goals / Non-Goals

**Goals:** exact per-key limit across replicas; zero-setup local dev and tests; minimal code; one Redis client library.
**Non-Goals:** Redis security/persistence, HA Redis, sliding windows, Redis-backed key store, a Redis only for limiting.

## Decisions

**D1. `rate-limit-redis` on the existing `ioredis` client.** `new RedisStore({ sendCommand: (command, ...args) => client.call(command, ...args) as Promise<RedisReply> })`. No `redis` (node-redis) dependency: two client libraries for one server is extra code and extra connections for nothing. Counters use the library's fixed-window script, so behaviour matches the in-memory store (same 2× edge burst caveat, already documented).

**D2. Same `REDIS_URL`.** Queue mode and the shared limiter turn on together. Unset → stdout sink and in-memory store, so `make dev`, unit tests and the harness integration test need no Redis. A separate variable would allow a mix nobody needs (shared limit, stdout sink).

**D3. Wiring.**
- `redisStore.ts`: `createRedisStore(client)` returns a `RedisStore` built on that client. It does not connect; the caller owns the client's lifecycle.
- `limiter.ts`: `createRateLimiter({limit, windowMs}, store?)` passes `store`, `passOnStoreError: true`, and a `logger` that writes JSON lines through `shared/log` (the library's default logs to `console`).
- `app.ts`: `AppOptions` gains optional `rateLimitStore`.
- `index.ts`: in queue mode, wait for the client's `ready` event (with a timeout) before building the store and calling `listen`. A connection error or timeout logs a JSON error naming Redis and exits with code 1. The store and the BullMQ `Queue` share the one client (`Queue` issues no blocking commands, so sharing is safe).

**D4. Fail open at runtime.** `passOnStoreError: true` lets requests through when a store call throws, and the limiter logger records the error. Because the limiter and the queue use the same Redis, an outage results in the queue's `503` (clients retry), not `202`. Failing open still matters: without it the limiter would turn the outage into a `500`. Trade-off: abuse is not throttled while Redis is down, which is harmless because nothing is being ingested then.

**D5. Compose.** No change expected: `api` already sets `REDIS_URL=redis://redis:6379` and depends on `redis` with `condition: service_healthy`; `restart: unless-stopped` covers a late Redis.

**D6. Tests.** Unit tests stay Redis-free. Cross-replica behaviour: **two `createApp` instances sharing one counter** (a small in-test store over a shared `Map`; a single `MemoryStore` instance passed to two limiters trips `express-rate-limit`'s `ERR_ERL_STORE_REUSE` validation): a burst split across the two apps is limited at `limit` total. Fail-open: a store whose `increment` rejects → `202`, and the logger writes a JSON error. Following the existing `*.integration.test.ts` convention, a test that runs only when `REDIS_URL` is set builds two apps on two `createRedisStore` instances against real Redis and checks the same split burst. Docker verification covers the rest (`make scale N=3 && make harness`).

## Risks / Trade-offs

- [Extra Redis round trip per request] → acceptable; Redis is local to the compose network and already on the request path for enqueue.
- [Fail open during outage] → documented and logged; ingestion is already returning `503`.
- [API now refuses to start without Redis in queue mode] → intended (spec); compose ordering and restart policy handle startup order.
- [Secrets in Redis] → the limiter key is the `apiKeyId`, never the raw API key.

## Open Questions

None blocking.
