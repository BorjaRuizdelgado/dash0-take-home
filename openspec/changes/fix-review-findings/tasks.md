# Tasks

## 1. Housekeeping

- [x] 1.1 Confirm `supertest` is imported only from `*.test.ts` files (`grep -rln supertest src harness`), move it to `devDependencies`, update the lockfile, and verify `make check` passes
- [x] 1.2 Add `"packageManager": "pnpm@<latest 9.x from npm view pnpm@9 version>"` to `package.json`, change both `corepack prepare pnpm@9 --activate` lines in the Dockerfile to `corepack install`, and verify `corepack pnpm --version` prints 9.x and `docker compose build` succeeds
- [x] 1.3 Remove the "pnpm version" entry from `docs/known-issues.md` and the `PNPM="corepack pnpm@9"` hint from the Makefile comment, and verify that `make install` with Corepack enabled uses pnpm 9 and leaves the lockfile unchanged

## 2. Integration test target

- [x] 2.1 Add a `test-integration` Makefile target (with a `##` help line). It starts `log-service-redis-test` on port 6390, waits for `redis-cli ping`, runs the suite with `REDIS_URL=redis://localhost:6390`, removes the container in a `trap`, and exits with the test exit code. Verify that `make test-integration` shows 0 skipped test files and `docker ps -a` shows no leftover container
- [x] 2.2 Verify the failure path: make one test fail on purpose, run `make test-integration`, confirm it exits non-zero with no container left behind, then revert the failing test
- [x] 2.3 Document `make test-integration` in the README (Quick start list and the "Queue and worker" section that mentions skipped tests), and verify `make help` lists it

## 3. Failed-records counter

- [x] 3.1 Add the `records.failed` counter (unit `{record}`) to `src/shared/metrics.ts`, with an `add(count, attributes)` wrapper
- [x] 3.2 In `src/worker/processor.ts`, widen `ProcessorJob` to include `opts`, and in the `catch` increment `records.failed` with `log.level` when `attemptsMade + 1 >= (opts.attempts ?? 1)`. Add cases to `processor.metrics.test.ts` (final attempt counts 1, earlier attempt counts 0, a missing `attempts` counts as final) and verify they pass
- [x] 3.3 Verify against Redis with `make test-integration`, adding a case to `queue.integration.test.ts` if no existing test covers it: a `simulateFailure` record moves `records.failed` by 1 and `jobs.failed` by 4
- [x] 3.4 Add `records.failed` to the metrics table in `docs/observability.md`, and say there that `jobs.*` count attempts while `records.*` count entries

## 4. Configuration validation

- [x] 4.1 Add `parseIntEnv` in `src/shared/env.ts` with unit tests (unset, empty, valid, `abc`, `10kb`, `-1`, `1.5`, below min, above max, and an error message that names the variable and its value), and verify they pass
- [x] 4.2 Use it for `WORKER_CONCURRENCY` (min 1, default 5) in `src/worker/config.ts`, extend `config.test.ts` with `abc` and `0`, and verify they pass
- [x] 4.3 Replace the import-time `config` in `src/api/config.ts` with `loadApiConfig(env)`, covering `PORT` (1–65535, default 3003), `BODY_LIMIT_BYTES` (min 1, default 1048576), `MAX_BATCH_SIZE` (min 1, default 1000), `MAX_QUEUE_DEPTH` (min 0, default 10000) and the service config file. Call it inside `main()` in `src/api/index.ts`, extend `src/api/config.test.ts`, and verify that `MAX_BATCH_SIZE=abc make start` exits 1 with a JSON error naming the variable
- [x] 4.4 Document the validation and the new `MAX_QUEUE_DEPTH` variable in the README's variable table

## 5. Queue-full backpressure

- [x] 5.1 Add `QueueFullError` to `src/api/queue/errors.ts`. In `errorHandler`, map it to `503`, `{"error":"Queue full"}` and `Retry-After: 5`, and verify it with a case in `src/api/http/errors.test.ts`
- [x] 5.2 Change `createQueueSink(queue, { maxDepth })` to check `getWaitingCount()` before `addBulk`: throw `QueueFullError` at or above the limit, skip the check when `maxDepth` is 0, and turn a failed count into `QueueUnavailableError`. Extend `queueSink.test.ts` for each case, including that `addBulk` is not called when the queue is full, and verify the tests pass
- [x] 5.3 Pass `config.maxQueueDepth` from `src/api/index.ts`, add `MAX_QUEUE_DEPTH: ${MAX_QUEUE_DEPTH:-10000}` to the api service in `docker-compose.yml`, and add a router-level test showing an invalid batch gets `400` while the queue is full
- [x] 5.4 Verify end to end: `make down && MAX_QUEUE_DEPTH=1 make up`, stop the worker, post two batches, and check that the second gets `503` with `Retry-After`
- [x] 5.5 Document backpressure in the README ("Queue and worker") and add its non-atomic overshoot to `docs/known-issues.md`

## 6. API clean shutdown

- [x] 6.1 In `src/api/index.ts`, add a `shuttingDown` guard. Await `server.close()` (plus `closeIdleConnections()`) raced against a 5 s timeout that ends in `closeAllConnections()`, then close the queue and Redis and flush telemetry. Keep functions within the lint limits (extract helpers if needed) and verify `make lint` passes
- [x] 6.2 Verify by hand in compose: post a large batch and run `docker compose kill -s SIGTERM api` while it is in flight. Check that the request gets `202`, the records are processed by the worker, and the api logs one "Received SIGTERM" line. Then send SIGTERM and SIGINT in quick succession and check there is a single shutdown log line and exit code 0

## 7. nginx JSON 413

- [x] 7.1 In `nginx.conf`, set `client_max_body_size 2m;` and add `error_page 413 = @payload_too_large;` with a named location that returns JSON `{"error":"Payload too large"}` as `application/json`. Verify with `make up`: a 1.5 MB body and a 3 MB body to `localhost:8080/logs/json` both get `413` with a JSON body
- [x] 7.2 Remove the "Oversize body via nginx" entry from `docs/known-issues.md`

## 8. Startup log known issue

- [x] 8.1 Run `make up` and check `docker compose logs api | grep "Server started"`. If the line is there, remove the "Startup log line" entry from `docs/known-issues.md`. If it is not, find the cause (for example, output buffering or the telemetry startup order), fix it, and verify the line appears

## 9. API Redis command timeout

- [x] 9.1 Add a `REDIS_COMMAND_TIMEOUT_MS = 2000` constant and pass `commandTimeout` to the API's IORedis client in `createQueueResources` (`src/api/index.ts`), leaving the worker's client unchanged. Extend `queueSink.test.ts` to show that a rejected `addBulk` or `getWaitingCount` (simulated timeout) becomes `QueueUnavailableError`, and verify the tests pass
- [x] 9.2 Add a Redis-gated integration test (it runs under `make test-integration`): a client with `commandTimeout` against a Redis blocked by `CLIENT PAUSE 4000 ALL`. Show that a valid batch through `createApp` with the real queue sink and Redis rate-limit store answers `503` JSON within 5 s, and `202` once the pause ends (implemented with a 6000 ms pause: at 4000 ms the depth check's 2 s timeout can fire just after the pause ends, which made the test flaky)
- [x] 9.3 Update the README's Redis notes and the "Redis is a single point of failure" entry in `docs/known-issues.md` to say a Redis that does not answer gives `503` within about 2–4 s

## 10. API Redis spans

- [x] 10.1 Add a `{ redisSpans }` option to `startTelemetry` in `src/shared/telemetry.ts` that controls whether `IORedisInstrumentation` is registered. Extend `telemetry.test.ts` for both values and verify the tests pass
- [x] 10.2 Replace `src/shared/instrument.ts` with `src/api/instrument.ts` (`redisSpans: false`) and `src/worker/instrument.ts` (`redisSpans: true`), keep each as the first import of its entrypoint with the existing ordering comment, and verify `make lint typecheck` passes
- [x] 10.3 Extend `src/worker/tracing.integration.test.ts` (Redis-gated) to show that a request enqueuing 50 records records no ioredis spans in the API, still has exactly one `addBulk` producer span, and its worker job spans still join the trace. Verify with `make test-integration`
- [x] 10.4 Update `docs/observability.md`: ioredis spans come from the worker only, and the first-import rule now names the two per-service instrument modules

## 11. Partial enqueue documentation

- [ ] 11.1 Add a "Partial enqueue on failure" entry to `docs/known-issues.md`: `addBulk` is a pipeline, not a transaction, so a `503` can follow a partial enqueue and a client retry processes those records twice. Link it from the README's "Queue and worker" behaviour list

## 12. Final integration check

- [ ] 12.1 Run `make check`, `make test-integration`, `make otel-validate`, and `make up && make harness`, and verify all pass with no scenario failures

## Workflow follow-up

- Archive the change once it has been reviewed, and sync the delta specs into `openspec/specs/`.
