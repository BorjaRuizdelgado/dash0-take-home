# Design

## Context

Existing skeleton: TypeScript, Express 4, tsx, vitest, pnpm; `src/app.ts` exposes `createApp()` (good for testing without a port), `src/config.ts` reads env. The full assignment (see README) later adds API-key auth, per-key rate limiting, an in-memory queue, a concurrent worker with retries, and OpenTelemetry. This change only builds the foundation and must not block those.

## Goals / Non-Goals

**Goals:**
- Ship five independently reviewable PRs, each green on `make check`.
- Establish seams (middleware slot, `LogSink`) so later features are additive.

**Non-Goals:**
- Auth, rate limiting, queue, worker, retries, OTel, persistence.
- Production hardening of the container (non-root user, healthcheck beyond the basics, CI pipeline).

## Decisions

**D1. Validation with zod.** One schema is both the validator and the inferred `LogRecord` type, with per-issue paths giving us the index-based error messages for free. Alternatives: hand-written checks (more code, more bugs), ajv (JSON-schema, weaker TS inference). Schema is `.strict()` so typos in field names fail loudly; free-form data belongs in `meta`.

**D2. Atomic batch.** Validate all, then emit. Partial acceptance forces clients to work out which records landed; with a future queue it also complicates retries. 400 on any invalid record.

**D3. `LogSink` seam.** `interface LogSink { push(records: LogRecord[]): void }`. The route depends on the interface; this PR injects a `stdoutSink` (one `JSON.stringify` line per record via `process.stdout.write`). The queue PR swaps in a queue-backed sink. Rejected: building the queue now (YAGNI).

**D4. Middleware order as the auth/rate-limit seam.** `createApp()` mounts: `express.json({limit})` → (future: auth → rate limit) → `/logs` router → 404 → error handler. Auth must come before rate limit since the limiter keys on API key. Nothing is stubbed; only the layout and a comment-free, obvious place are reserved. Interfaces for key store/limiter are defined when they are built.

**D5. Layout.** `src/app.ts` (wiring), `src/config.ts`, `src/logs/{schema.ts,router.ts,sink.ts}`, `src/http/errors.ts` (JSON 404/error handler incl. 400 for bad JSON and 413). Small files keep us well under the lint limits. Tests colocated as `*.test.ts`; route tests use supertest against `createApp(sink)` with a fake sink to assert on what was emitted.

**D6. Lint.** ESLint 9 flat config + `typescript-eslint` recommended, plus core rules `complexity: 10`, `max-lines: 150` (skip blanks/comments), `max-lines-per-function: 40`, `max-depth: 3`, `max-params: 4`, `no-console` (use the sink/logger). Test files get relaxed `max-lines-per-function` only. No Prettier (YAGNI; add if formatting churn appears).

**D7. Compose topology.** `api` service (no `container_name`, no host port) + `nginx` publishing `8080` and proxying to `api:3003`. Docker's DNS returns all replicas, nginx resolves per request through the embedded resolver (`127.0.0.11`, variable in `proxy_pass`), so `--scale` changes are picked up without reload. Alternatives: published port range on the api service (clients must know ports), Traefik (heavier). The Dockerfile is multi-stage: `pnpm install` + `tsc` build, then a runtime image with prod deps running `node dist/index.js`.

**D8. Harness as a TypeScript CLI in `harness/`.** `scenarios.ts` exports an array of `{name, request: {method, path, headers?, body}, expectStatus}`; `run.ts` is a ~50-line runner using Node's built-in `fetch`, with `BASE_URL` (default `http://localhost:8080`) and optional scenario-name argument. Chosen over curl scripts (hard to extend, no assertions) and k6/autocannon (overkill now). Later PRs add scenarios (missing/invalid key → 401, burst → 429) and an optional repeat/concurrency field for rate-limit bursts. The runner's pure logic (compare/summary) is unit-tested; scenarios are verified by running it against the app in an integration test that starts `createApp()` on an ephemeral port.

**D9. Limits.** Body limit 1 MB and max batch 1000 records, both env-configurable via `config.ts`. Values are assumptions; they are cheap to change.

**D10. PR slicing.** One PR per task group: (1) lint, (2) API + tests, (3) Docker/compose, (4) Makefile + README, (5) harness. The Makefile comes after compose and before the harness so it can wrap everything; targets for not-yet-existing parts are not added early.

## Risks / Trade-offs

- [Strict schema rejects agents sending extra fields] → documented; relax with `.passthrough()` is a one-line change if required.
- [Per-instance in-memory rate limiting will be wrong behind N replicas: effective limit is N× the configured one] → known and deferred; call it out in the rate-limit change (options: sticky routing by key at nginx, or shared store).
- [nginx dynamic DNS resolution is subtle] → covered by a manual verification task (`make scale N=3` and observe distribution via container logs).
- [Complexity limits too tight for later code] → thresholds live in one config file and can be revisited with justification in a PR.

## Open Questions

- Exact log level set (`debug|info|warn|error`; maybe `fatal`/`trace`) – safe to extend later.
