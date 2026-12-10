# Proposal

## Why

A review against `docs/statement.md` found the service meets the brief but has gaps a reviewer would notice: the failure counter counts attempts rather than entries, the tests that prove trace propagation never run in `make check`, several known issues are one-line fixes, configuration is not validated, API shutdown can drop in-flight requests, nothing stops the queue from growing without bound, a Redis that stops answering makes API requests hang, large batches flood the API's span buffer, and a failed bulk enqueue can leave part of a batch queued. This change closes those gaps without changing the architecture (stdout/queue modes, BullMQ, nginx replicas, collector receivers and the messaging semconv exporter stay as they are).

## What Changes

- Add a `records.failed` counter that increases once per record that fails its last attempt, so "entries failed" is reported as the brief asks. `jobs.failed` keeps counting attempts.
- Add `make test-integration`, which starts a throwaway Redis, runs the full test suite including the Redis-gated integration tests, and removes the Redis container afterwards, pass or fail.
- Make nginx answer oversize bodies with the app's JSON error format instead of its HTML page.
- Pin pnpm 9 through `packageManager` in `package.json`.
- Remove the stale "Startup log line" known issue once the line is confirmed in compose logs (it already prints on the host).
- Move `supertest` from `dependencies` to `devDependencies`, so it is no longer in the production image.
- Validate `PORT`, `BODY_LIMIT_BYTES`, `MAX_BATCH_SIZE` (API) and `WORKER_CONCURRENCY` (worker) as positive integers (`PORT` also at most 65535). An invalid value makes the service refuse to start with a message naming the variable.
- API graceful shutdown: stop accepting connections and wait for in-flight requests to finish (bounded by a timeout) before closing the queue; a second signal during shutdown is ignored.
- Backpressure in queue mode: when the waiting queue depth is at or above `MAX_QUEUE_DEPTH` (default 10000, `0` disables), `POST /logs/json` answers `503` with a JSON error and a `Retry-After` header and enqueues nothing.
- Bound the API's Redis calls: a Redis command that gets no answer within 2 s fails, so a valid batch gets the JSON `503` within about 2 s instead of hanging until nginx returns an HTML `504`. The worker's Redis client is unchanged.
- Stop creating one Redis span per enqueued record in the API: Redis command spans are recorded in the worker only, so the number of API spans per request no longer grows with the batch size and spans are not dropped under load.
- Document that a bulk enqueue is not atomic: a `503` can follow a partial enqueue, and a client retry then processes those records twice. The queue-failure requirement is reworded to say so. No idempotency mechanism is added.
- Update `docs/known-issues.md`, `docs/observability.md` and `README.md` to match.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `observability`: adds a counter for records that exhausted their retries; the API's span count per request no longer depends on the batch size.
- `log-ingestion`: oversize bodies return JSON through the load balancer; queue-full backpressure; API configuration validation; API clean shutdown; bounded response time when Redis does not answer; queue-failure handling states that a `503` may follow a partial enqueue.
- `log-queue`: worker concurrency configuration is validated.
- `dev-workflow`: a Makefile target runs the queue-backed integration tests against a throwaway Redis; pnpm version is pinned.

## Impact

- Code: `src/shared/telemetry.ts`, `src/shared/instrument.ts` (per-service instrumentation), `src/shared/metrics.ts`, `src/worker/processor.ts`, `src/worker/config.ts`, `src/api/config.ts`, `src/api/index.ts`, `src/api/queue/queueSink.ts`, `src/api/http/errors.ts`, a new shared env-parsing helper, and tests next to each.
- Config and tooling: `nginx.conf`, `Makefile`, `package.json`, `pnpm-lock.yaml`, `docker-compose.yml` (pass `MAX_QUEUE_DEPTH`).
- API behaviour: a new `503` case with `Retry-After` when the queue is full. Clients already have to handle `503` (Redis unavailable), so this is not breaking.
- One extra Redis call (`getWaitingCount`) per accepted batch in queue mode.
- Traces: API traces no longer contain Redis command spans (rate-limit checks and enqueue commands). The BullMQ producer span still marks the enqueue.
