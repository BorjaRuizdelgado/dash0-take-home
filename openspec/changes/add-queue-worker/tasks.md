# Tasks

Each numbered group is one PR, merged in order. Every PR must leave `make check` green.

## 1. PR – Async sink and queue producer

- [x] 1.1 Add `bullmq`; make `LogSink.push` return `Promise<void>`; update `stdoutSink`, router (await + `next(err)`) and existing tests
- [x] 1.2 Add `src/queue/queueSink.ts`: `createQueueSink(queue)` → `addBulk` one job per record with `attempts: 3`, fixed 1 s backoff, `removeOnComplete`, bounded `removeOnFail`
- [x] 1.3 Error handler maps enqueue failure to `503 {error}`; `index.ts` uses the queue sink when `REDIS_URL` is set, else `stdoutSink`; add `redisUrl` to `config.ts`
- [x] 1.4 Tests: queue sink (stub queue: job per record, options, rejection), router `503`, no partial acceptance

## 2. PR – Worker service

- [x] 2.1 `src/queue/processor.ts`: `createProcessor` with injected `sleep`/`random`/`write`, delay uniformly 1–5 s, writes JSON line
- [x] 2.2 `src/worker.ts`: BullMQ `Worker` with `concurrency` (default 5, `WORKER_CONCURRENCY`), graceful shutdown on `SIGTERM`/`SIGINT`; `worker` script in `package.json`
- [x] 2.3 Unit tests for the processor (delay bounds, output, failure propagates)
- [x] 2.4 Redis integration test, skipped without `REDIS_URL`: flaky processor succeeds on attempt 3; always-failing ends failed after 3 attempts; concurrency never exceeds 5

## 3. PR – Compose, Makefile and docs

- [ ] 3.1 `docker-compose.yml`: `redis:7-alpine` (skip if already added by the rate-limit change), `REDIS_URL` on `api`, `worker` service (same image, `CMD ["node","dist/worker.js"]`, `scale`-able)
- [ ] 3.2 Makefile: `worker` target (host), `redis` helper for local runs, `logs` still works; `make help` updated
- [ ] 3.3 Verify: `make up`, post a batch (or `make harness`), watch worker output with delays; `docker compose stop redis` → `503`; kill worker mid-batch and confirm records are still processed
- [ ] 3.4 README: short "Queue and worker" section (architecture in 3 lines, env vars, retry/concurrency/delay); `docs/known-issues.md`: at-least-once, Redis SPOF, no tracing yet
