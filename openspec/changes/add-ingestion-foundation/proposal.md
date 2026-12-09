# Proposal

## Why

The repo is a bare Express "Hello World". The take-home needs a log ingestion service with auth, rate limiting, a queue, a worker and OpenTelemetry. Before any of that, we need a quality gate, a first real endpoint, a reproducible way to run and scale it, and a way to exercise it with good and bad requests. Landing this foundation first keeps later PRs (auth, rate limiting, queue/worker, OTel) small and reviewable.

## What Changes

- Add an ESLint (flat config, typescript-eslint) quality gate that caps cyclomatic complexity, function length, file length, nesting depth and parameter count, plus `typecheck` and `lint` scripts.
- Add `POST /logs/json`: accepts a JSON array (1-N) of log records, validates the whole batch, writes each accepted record to STDOUT as one JSON line, and responds `202` (or `400`/`413` with a clear error body). Records are handed to a `LogSink` interface so the future queue replaces STDOUT logging without touching the route.
- Leave explicit seams for auth and rate limiting (an ordered middleware slot in front of the route). Neither is implemented here.
- Add a `Dockerfile` and `docker-compose.yml` (API + nginx load balancer) so `docker compose up --scale api=N` works.
- Add a `Makefile` as the single entry point: `install`, `dev`, `start`, `lint`, `typecheck`, `test`, `check`, `up`, `down`, `scale`, `harness`.
- Add a request harness (`harness/`) with named good/bad scenarios and expected status codes, runnable against any base URL, designed so load/rate-limit scenarios can be added later.
- Out of scope (later PRs): API key auth, rate limiting, queue, worker, retries, OpenTelemetry/Dash0.

## Capabilities

### New Capabilities
- `log-ingestion`: HTTP contract for `POST /logs/json`: payload shape, validation, status codes, and STDOUT emission of accepted records.
- `dev-workflow`: how the project is checked, run, scaled and exercised: lint rules/thresholds, Makefile targets, compose topology, request harness.

### Modified Capabilities
<!-- None: no existing specs. -->

## Impact

- Code: `src/app.ts` (mount router), new `src/logs/` module, `src/config.ts` (body size limit), new `harness/`.
- New files: `eslint.config.mjs`, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `nginx.conf`, `Makefile`; README run instructions.
- Dependencies: dev: `eslint`, `typescript-eslint`, `supertest` (+types); runtime: `zod`.
- Delivery: five PRs, one per task group in `tasks.md`, each independently green (`make check`).
