# Design

## Context

`createApp(sink, limits)` mounts `express.json` → `/logs` router. `config.ts` is env-only. The foundation design reserved auth → rate limit before the router and flagged N× limits behind N replicas.

## Goals / Non-Goals

**Goals:** statement-compliant auth and rate limiting, cheap per request, swappable stores, three small PRs.
**Non-Goals:** key management, persistence, shared limiter, per-key limits, IP limiting.

## Decisions

**D1. Order: auth → rate limit → body parse → router, mounted on `/logs`.** Rejecting before JSON parsing avoids paying for large bodies from unauthenticated or throttled clients. Limiter state exists only for valid keys, so invalid keys can't grow memory. Other paths stay public 404.

**D2. `KeyStore`.** `interface KeyStore { resolve(token: string): string | undefined }` returns the key id. `createMemoryKeyStore(keys)` maps `sha256(key)` → id. Lookup is one hash + `Map.get`: O(1), and no early-exit string compare of the secret, so no timing oracle. Alternative: `timingSafeEqual` over a key list is O(n) — rejected. The middleware stores the id in `res.locals.apiKeyId`; the raw key is never retained or logged.

**D3. `express-rate-limit`** with `keyGenerator: res.locals.apiKeyId`, `limit`/`windowMs` from config, `standardHeaders: 'draft-7'`, `legacyHeaders: false`, custom handler returning the project's JSON error shape. Default MemoryStore (a `Map`, one timer) fits the "in-memory is fine" rule and is replaceable via the library's `Store` interface. Fixed window allows up to 2× burst at a window edge; acceptable for this exercise and noted in the README.

**D4. Config file.** `config/service.json`: `{ "rateLimit": {"limit":10,"windowMs":1000}, "apiKeys":[{"id":"demo","key":"dev-key-change-me"}] }`, loaded once at startup via `CONFIG_FILE` (default `config/service.json`) and validated with zod in `src/config.ts`; fail fast on error. A dev key is committed on purpose so `make up` and `make harness` work with zero setup; real deployments mount their own file. The Dockerfile copies `config/`. Env vars for port/body/batch stay as they are (no migration, YAGNI).

**D5. Wiring.** `createApp(sink, options)` takes `{bodyLimit, maxBatchSize, keyStore, rateLimit}`; tests inject a tiny store and limit. `index.ts` builds them from config.

**D6. nginx stickiness.** Replace the variable-`proxy_pass` trick with `upstream api { zone api 64k; hash $http_authorization consistent; server api:3003 resolve; }`. The `resolve` parameter on open-source nginx needs ≥1.27.3 plus the existing `resolver`, and keeps `--scale` working without reload. If it can't be made to work, fall back to documenting the N× caveat in `docs/known-issues.md` and drop the nginx change. Requests with no header all hash to one replica, which is harmless since they get 401.

**D7. Harness.** `Scenario.request` gains optional `repeat` (default 1): requests are sent sequentially and only the final status is compared. The runner reads `API_KEY` (default: the dev key) and adds `Authorization` unless the scenario sets `auth: false` or its own header. The burst scenario runs last and the runner waits out the rate-limit window before it, so earlier scenarios can't consume its budget.

**D8. Tests.** Unit: keystore, auth middleware, config validation. Route-level with supertest: 401 cases, 429 with a tiny limit (`limit: 2`), independent keys, 401 flood never 429, window reset using a short `windowMs`. Harness integration test runs all scenarios against `createApp()`.

## Risks / Trade-offs

- [nginx `resolve` unsupported by the pinned image] → verify in PR 7; documented fallback.
- [Fixed-window burst edge] → documented.
- [Committed dev key] → clearly named, overridable via `CONFIG_FILE`; documented.
- [Per-key hashing on a changing `Authorization` header] → clients that rotate keys simply move replicas; fine.

## Open Questions

None blocking.
