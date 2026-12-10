# Proposal

## Why

`POST /logs/json` is open to anyone and unthrottled. The exercise requires Bearer API-key auth and a per-key rate limit (e.g. 10 req/s), both in memory but swappable later, and the request harness must be able to exercise them.

## What Changes

- Add Bearer API-key auth on `/logs`: missing or unknown key → `401`. Keys live behind a `KeyStore` interface (in-memory implementation; keys stored as SHA-256 digests for O(1) lookup).
- Add a per-key rate limit using `express-rate-limit` (default 10 req/s): over the limit → `429` with `Retry-After`. Auth runs first, so unauthenticated traffic never creates limiter state.
- Add one JSON config file (`config/service.json`, override with `CONFIG_FILE`) with `rateLimit` and `apiKeys`, validated with zod. Existing env vars (port, body limit, batch size) are unchanged.
- nginx hashes on the `Authorization` header so each key always reaches the same replica, making the in-memory limit exact under `make scale`.
- Extend the harness: scenario headers/repeat count, auth and burst scenarios, API key from env; update README, Makefile and docs.
- Out of scope: key management endpoints, persistent key store, shared (Redis) limiter, per-key limits, IP-based limiting, queue/worker/OTel.

## Capabilities

### New Capabilities
- `api-auth`: Bearer API-key authentication contract and key-store seam.
- `rate-limiting`: per-key request limit, response contract, configuration.

### Modified Capabilities
- `dev-workflow` (not yet in main specs; added by `add-ingestion-foundation`): harness scenarios may carry headers and a repeat count, and the harness authenticates with a configurable key. Recorded here as a requirement in the new specs' scenarios rather than a delta, since the foundation change is not archived yet.

## Impact

- Code: `src/app.ts` (middleware order), `src/config.ts` (load file), new `src/auth/`, `src/rate-limit/`, `src/index.ts`, `harness/*`.
- New files: `config/service.json`; changes to `nginx.conf`, `Dockerfile`, `Makefile`, `README.md`, `docs/known-issues.md`.
- Dependencies: runtime `express-rate-limit`.
- Delivery: three PRs (auth, rate limit + nginx, harness + docs), each green on `make check`.
