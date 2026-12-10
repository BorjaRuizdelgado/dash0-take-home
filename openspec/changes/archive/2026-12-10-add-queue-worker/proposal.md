# Proposal

## Why

`POST /logs/json` currently writes straight to STDOUT. The statement requires pushing validated logs onto a queue and having a separate background worker drain it with a processing delay, bounded concurrency and retries. A queue shared between API replicas and workers is also what lets the API scale horizontally.

## What Changes

- Add a BullMQ queue on Redis. BullMQ gives retries with backoff, worker concurrency and delayed/pull-based consumption out of the box, so none of it is hand-written.
- The API enqueues each accepted record as one job and responds `202` only after the enqueue succeeds; if the queue is unreachable it responds `503`.
- Add a small worker service (`src/worker.ts`): concurrency 5, up to 3 attempts per record, waits a random 1–5 s, then prints the record to STDOUT.
- `docker-compose.yml`: add `redis` (shared with `add-shared-rate-limit-store`; whichever lands first adds it) and a `worker` service. Makefile gains `worker` and keeps `check`/`up`/`down` working.
- Docs: short README section and known issues.
- Out of scope: OpenTelemetry/Dash0 spans (next layer), dead-letter handling beyond BullMQ's failed set, Redis auth/persistence tuning, metrics, graceful-drain tuning beyond `worker.close()`.

## Capabilities

### New Capabilities
- `log-queue`: records are queued durably and processed by a worker with delay, bounded concurrency and retries.

### Modified Capabilities
- `log-ingestion`: accepted records go to the queue instead of STDOUT; `503` when the queue is unavailable.
- `dev-workflow`: Makefile and compose cover the worker and Redis.

## Impact

- Code: `src/logs/sink.ts` (async `LogSink`), `src/logs/router.ts`, new `src/queue/` (queue sink, worker processor), `src/worker.ts`, `src/index.ts`, `src/config.ts`.
- Files: `docker-compose.yml`, `Dockerfile` (shared image, worker overrides `CMD`), `Makefile`, `README.md`, `docs/known-issues.md`.
- Dependencies: runtime `bullmq`.
- Delivery: three small PRs.
