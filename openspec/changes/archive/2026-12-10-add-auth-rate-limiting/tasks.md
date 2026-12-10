# Tasks

Each numbered group is one PR, merged in order. Every PR must leave `make check` green.

## 1. PR 6 – API-key auth

- [x] 1.1 Add config loading to `src/config.ts`: read `CONFIG_FILE` (default `config/service.json`), validate `apiKeys` (≥1, unique ids) and `rateLimit` (positive ints) with zod, fail fast; add `config/service.json` with the dev key; unit tests for valid/invalid files
- [x] 1.2 Add `src/auth/keyStore.ts` (`KeyStore`, `createMemoryKeyStore` over SHA-256 digests) and tests
- [x] 1.3 Add `src/auth/middleware.ts` (Bearer parse, 401 JSON, sets `res.locals.apiKeyId`) and tests: valid, missing, wrong scheme, unknown key
- [x] 1.4 Wire in `createApp(sink, options)`: `/logs` → auth → `express.json` → router; unknown routes still 404; update `index.ts`, existing route/error/harness-integration tests to pass a key store and header; copy `config/` in the Dockerfile
- [x] 1.5 Verify end to end with `make dev` + curl (401 / 202)

## 2. PR 7 – Rate limiting and nginx stickiness

- [x] 2.1 Add `express-rate-limit`; add `src/rate-limit/limiter.ts` (key = `apiKeyId`, config-driven, JSON 429 + `Retry-After`) and wire after auth
- [x] 2.2 Tests: over limit → 429 with `Retry-After`, independent keys, 401 flood never 429, window reset, custom limit
- [ ] 2.3 (attempted; NOT feasible: `hash` + `server ... resolve` does not stick on nginx 1.27.5, nginx change reverted, see 2.4) Switch `nginx.conf` to an `upstream` with `hash $http_authorization consistent` and `server api:3003 resolve`; verify `make up`, `make scale N=3` (replicas picked up, a key sticks to one replica via container logs, burst limited at 10/s total)
- [x] 2.4 If 2.3 is not feasible, revert nginx and document the N× caveat in `docs/known-issues.md`

## 3. PR 8 – Harness, Makefile and docs

- [x] 3.1 Extend `harness/scenarios.ts`/`run.ts`: optional `repeat`, `Authorization` from `API_KEY` (default dev key), opt-out for no-auth scenarios; unit tests for new logic
- [x] 3.2 Add scenarios: missing key → 401, invalid key → 401, valid key → 202, burst → 429; existing scenarios authenticated; integration test runs all against `createApp()` with a small limit
- [x] 3.3 Makefile: `harness` passes `API_KEY`/`BASE_URL` through; verify `make up && make harness` and `make scale N=3 && make harness`
- [x] 3.4 README: short auth, rate limit, config file and harness-key sections; update `docs/known-issues.md`; remove the "planned scenarios" paragraph

## Workflow follow-up

- Archive this change and `add-ingestion-foundation` after all PRs are merged.
