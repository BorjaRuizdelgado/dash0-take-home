# Design

## Context

See proposal.md for the motivation. These facts about the current code shape the approach:

- `createProcessor` (`src/worker/processor.ts`) wraps each attempt in the `log.process` span and already increments `jobs.failed` in its `catch`. It receives a `Pick<Job, 'data' | 'attemptsMade'>`. `attemptsMade` is 0 on the first attempt.
- `createQueueSink` (`src/api/queue/queueSink.ts`) is the only code that enqueues. It wraps any `addBulk` error in `QueueUnavailableError`, which `errorHandler` maps to `503`.
- The router validates before it calls the sink, so an invalid batch never reaches the sink.
- `src/api/config.ts` builds `config` at import time with bare `parseInt`. The worker already has `loadWorkerConfig(env)`, which throws, and its entrypoint logs the error and exits 1.
- `shutdown()` in `src/api/index.ts` calls `server.close()` without waiting for it, and has no re-entry guard. The worker has the guard.
- Running the API on the host in stdout mode prints `{"level":"info","message":"Server started",...}`. So the "never observed" known issue is either stale or specific to compose.
- The image builds with `corepack prepare pnpm@9`. The lockfile is `lockfileVersion: '9.0'`.
- Five test files are gated with `describe.skipIf(!process.env.REDIS_URL)`.
- The API's Redis client is `new IORedis(url, { maxRetriesPerRequest: null, enableOfflineQueue: false })`, with no `commandTimeout`. The rate-limit store, the queue and the depth gauge all share it. `enableOfflineQueue: false` fails commands fast only while the client is disconnected. A Redis that is connected but not answering makes commands wait forever, and nginx's `proxy_read_timeout` (60 s) ends the request with an HTML `504`.
- `startTelemetry` registers the same instrumentations (`http`, `express`, `ioredis`) in both services. `src/shared/instrument.ts` is the single side-effect module that both entrypoints import first.
- In BullMQ 6.7, `addBulk` sends one `EVALSHA` per job through an ioredis **pipeline**, not a `MULTI` (`redis-queue-backend.js`, `addJobs`). Each pipelined command goes through `sendCommand`, which the ioredis instrumentation wraps, so a 1000-record batch records about 1000 spans in one request. The SDK's batch span processor holds 2048 spans and exports at most 512 every 5 s, so spans are dropped under load. The ioredis instrumentation's default `requireParentSpan: true` already keeps the worker's background polling out of traces.

## Goals / Non-Goals

**Goals:**
- Each fix is local to the module that owns the behaviour, and is unit-tested there.
- Behaviour that clients see changes only by the new queue-full `503`.

**Non-Goals:**
- No change to the stdout/queue modes, BullMQ, the nginx replica setup, the collector receivers or `MessagingSemconvExporter`.
- No change to log record validation rules or to the worker's STDOUT output format.
- No exact global queue cap (see Risks).

## Decisions

### Failed-records counter is counted in the processor, using the job's attempt budget
In the processor's `catch`, after `jobs.failed`, increment a new `records.failed` counter when `job.attemptsMade + 1 >= (job.opts.attempts ?? 1)`. To make that possible, widen `ProcessorJob` to include `opts`.
- Name: `records.failed` (unit `{record}`, attribute `log.level`). It pairs with `records.accepted` and keeps the `jobs.*` = attempts and `records.*` = entries split.
- *Alternative:* BullMQ's `worker.on('failed')` event in `index.ts`. Rejected because that code is not unit-tested, runs outside the span, and would split the failure metrics across two files.
- *Alternative:* an `final` attribute on `jobs.failed`. Rejected because querying entries would then need a filter, and the brief names a counter for entries.

### Backpressure is checked in the queue sink and raised as its own error
`createQueueSink(queue, { maxDepth })` calls `queue.getWaitingCount()` before `addBulk`. When `maxDepth > 0 && depth >= maxDepth`, it throws `QueueFullError`. `errorHandler` maps that error to `503`, `{ "error": "Queue full" }` and `Retry-After: 5`. If `getWaitingCount` itself fails, the sink throws the existing `QueueUnavailableError`, so a Redis outage behaves as before.
- **Waiting count only.** It ignores delayed and active jobs, and matches the `queue.depth` metric, so the threshold can be read straight off the dashboard.
- **Fixed `Retry-After` of 5 s.** At the default worker rate (about 1.7 records/s per worker), a full queue does not drain quickly. A short constant tells clients to back off without pretending to predict when the queue will drain. It is a constant in `errors.ts`, not configuration.
- **Validation runs first**, because the router already calls the sink only after the batch is valid. So an invalid batch still gets `400`.
- *Alternative:* an atomic Lua check-and-enqueue. Rejected because it needs custom Redis scripting next to BullMQ's own, and a soft limit is enough to bound memory.
- *Alternative:* `429`. Rejected because `429` already means "this key is over its rate". A full queue concerns the whole service, not one client, so `503` is the accurate status.

### One strict integer parser for env vars
Add `parseIntEnv(env, name, { default, min, max? })` in `src/shared/env.ts`. It accepts only `/^\d+$/` after trimming. An unset or empty variable returns the default. Anything else throws `Error("<NAME> must be an integer between <min> and <max>, got \"<value>\"")`.
- The API moves to `loadApiConfig(env = process.env)`, which `main()` calls. A bad value is then caught by the existing `main().catch`, which logs a JSON error line and exits 1. Today it would surface as an uncaught exception at import time. The service config file is loaded at the same point.
- `loadWorkerConfig` uses the same helper for `WORKER_CONCURRENCY`, with min 1.
- *Alternative:* a zod schema over `process.env`. Rejected because it is more code than four integers need, and its error messages would need reshaping to name the variable.

### API shutdown waits for the HTTP server, bounded
`shutdown()` gets a `shuttingDown` guard like the worker's. It then:
1. Calls `server.close()` wrapped in a promise, plus `server.closeIdleConnections()`.
2. Races that promise against a 5 s timer, after which it calls `server.closeAllConnections()`.
3. Closes the queue and Redis, and flushes telemetry.

The timeout is 5 s, not 10 s, so the whole shutdown fits inside Docker's default 10 s stop grace period. Requests here are a validation plus an enqueue, so 5 s is ample.

### nginx returns JSON for its own 413 and leaves room for the app's
In `nginx.conf`, set `client_max_body_size 2m;`, which is above the app's 1 MiB default, so the app's own JSON `413` is what clients normally get. Add `error_page 413 = @payload_too_large;` with a named location that returns `413` with `default_type application/json` and `{"error":"Payload too large"}`. So even bodies over 2 MB, or a raised `BODY_LIMIT_BYTES`, get JSON.

### `make test-integration` owns its Redis container
The recipe runs `redis:7-alpine` as `log-service-redis-test` on host port 6390, waits until `redis-cli ping` succeeds, and runs `REDIS_URL=redis://localhost:6390 $(PNPM) test`. It keeps the exit code, removes the container (`docker rm -f`) in a `trap` so a failure or Ctrl-C still cleans up, and exits with that code. Using a separate port and name means it never touches `make redis` (6379).

### API Redis commands time out after 2 s
Add `commandTimeout: 2000` to the API's IORedis options in `createQueueResources`. A timed-out command rejects:
- in `addBulk` or `getWaitingCount`, the queue sink turns that into `QueueUnavailableError`, so the client gets a JSON `503`;
- in the rate-limit store, the limiter's existing `passOnStoreError` lets the request through.

The worst case is two commands in a row, the rate-limit check and then the depth check, which is about 4 s. The spec allows 5 s.
- **Not on the worker.** BullMQ's blocking connection waits on `BZPOPMIN` on purpose. The worker builds its own client, so the timeout stays on the API side.
- **`maxRetriesPerRequest: null` stays.** The timeout bounds a single command, which is the failure we saw. Changing the retry policy as well would change how the API behaves across reconnects, for no gain here.
- *Alternative:* a whole-request timeout (Express middleware or nginx `proxy_read_timeout`). Rejected because it would still hold a Redis call open, and it answers with a generic error instead of the queue-unavailable `503`.
- The 2 s value is a constant next to `REDIS_READY_TIMEOUT_MS`, not a new environment variable.

### Redis command spans are recorded in the worker only
`startTelemetry(env, { redisSpans })` takes an option that decides whether `IORedisInstrumentation` is registered. The shared side-effect `src/shared/instrument.ts` is replaced by two one-line entry modules:
- `src/api/instrument.ts` calls it with `redisSpans: false`;
- `src/worker/instrument.ts` calls it with `redisSpans: true`.

Each entrypoint imports its own module first, keeping the "must be the first import" rule.

The API's trace still shows the enqueue through the BullMQ producer span (`addBulk`, with `messaging.batch.message_count`), and still propagates context to the jobs. What it loses is per-command spans for the rate-limit `EVALSHA` and the depth check. Their latency is still visible as time inside the HTTP span.
- *Alternative:* raise the batch span processor's `maxQueueSize`. Rejected because it keeps the cost (CPU, network, Dash0 ingest) and only moves the point where spans start dropping.
- *Alternative:* a sampler or span processor that drops ioredis spans whose parent is the `addBulk` producer span. Rejected because it is more code for spans nobody needs.
- *Alternative:* choose by `OTEL_SERVICE_NAME`. Rejected because it ties code behaviour to a deployment label.

### Partial enqueue is documented, not prevented
The pipeline in `addBulk` is not atomic, so a Redis failure partway through can leave some records queued behind a `503`. We document this in `docs/known-issues.md` next to "at-least-once delivery", and the queue-failure requirement says so explicitly.
- *Alternative:* an `Idempotency-Key` header mapped to deterministic job ids. Rejected for this change because BullMQ only deduplicates while a job still exists (`removeOnComplete: true` deletes it), so a real fix needs its own dedup store and a client contract.
- *Alternative:* enqueue the batch as a single job and fan it out in the worker. Rejected because it changes the queue architecture.

### Pin pnpm through `packageManager`
Set `"packageManager": "pnpm@9.<latest>"` (the exact version from `npm view pnpm@9 version`; Corepack requires an exact version). Change the Dockerfile's `corepack prepare pnpm@9 --activate` to `corepack install`, which reads the same field, so the two cannot drift.

## Risks / Trade-offs

- [The queue-full check is not atomic. Concurrent requests across replicas can each see depth just under the limit and all enqueue, so the overshoot is at most roughly replicas × concurrent requests × `MAX_BATCH_SIZE`.] → Accepted. The aim is to bound Redis memory, not to enforce an exact cap. Document it in `docs/known-issues.md`.
- [One extra Redis round trip per accepted batch.] → Small next to `addBulk` of up to 1000 jobs. Skipped entirely when `MAX_QUEUE_DEPTH=0`.
- [`records.failed` relies on `job.opts.attempts`. A job enqueued without `attempts` defaults to 1, so its first failure counts as final, which is correct for BullMQ.] → All jobs use `JOB_OPTIONS`. A unit test covers both the default and the configured budget.
- [The integration tests share one Redis and may share queue names across files that run in parallel.] → They already pass with a shared `REDIS_URL` (verified in the add-shared-rate-limit-store change). If running them in parallel proves flaky, run that target with `--no-file-parallelism`.
- [A 2 s command timeout can fail a legitimately slow `addBulk` of 1000 jobs on a loaded Redis, which would then 503 after a partial enqueue.] → `addBulk` of 1000 small jobs takes a few ms on a healthy Redis, so 2 s leaves plenty of headroom. The partial-enqueue case is documented. If it ever shows up, raise the constant.
- [Removing API Redis spans hides rate-limit store latency as its own span.] → It is still part of the HTTP span's duration, and Redis server metrics come from the collector's `redis` receiver.
- [`corepack install` in the Dockerfile needs a Corepack version that supports it (Node 20 ships one that does).] → `make up` in the tasks verifies the image still builds.
