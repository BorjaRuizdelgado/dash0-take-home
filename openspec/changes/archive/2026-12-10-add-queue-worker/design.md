# Design

## Context

`createApp(sink, options)` already takes a `LogSink`; today's sink writes to STDOUT synchronously. The queue slots in as a second sink implementation, so the router and validation stay unchanged.

## Goals / Non-Goals

**Goals:** shared durable queue, pull-based worker, delay + concurrency 5 + 3 retries with minimal custom code, testable without Redis for the logic.
**Non-Goals:** tracing, DLQ tooling, exactly-once, ordering guarantees.

## Decisions

**D1. BullMQ on Redis.** Alternatives: RabbitMQ (needs ack/retry/delay plugin or DLX wiring), SQS (cloud/emulator), `p-queue` in memory (not shared across replicas, lost on crash). BullMQ provides `attempts` + `backoff`, `Worker({concurrency})`, and the worker pulls jobs itself, which is the "retrieve" requirement. Redis is also already planned for the rate limiter (`add-shared-rate-limit-store`), so one infra dependency serves both.

**D2. One job per record.** Retries and concurrency then apply per log entry, as the statement says. The batch is enqueued with `queue.addBulk` (one round trip). Job options: `attempts: 3`, `backoff: {type: 'fixed', delay: 1000}`, `removeOnComplete: true`, `removeOnFail: 1000` (keep last failures for inspection, bounded).

**D3. Async sink.** `LogSink.push` becomes `Promise<void>`. The router awaits it and forwards errors to `next`; the error handler maps an enqueue failure to `503 {error: 'Queue unavailable'}`. Validation still runs first, so nothing is enqueued from an invalid batch. `stdoutSink` stays for tests/dev without Redis.

**D4. Worker processor is a plain function.** `createProcessor({minDelayMs, maxDelayMs, sleep, random, write})` returns `async (job) => { await sleep(random delay); write(job.data) }`. Dependencies are injected so unit tests run instantly and can force failures. The BullMQ `Worker` wiring in `src/worker.ts` is thin: `new Worker('logs', processor, {connection, concurrency: 5})`. Delay range, concurrency and attempts are constants in `config.ts` read from env with the statement's defaults (`WORKER_CONCURRENCY=5`), not a file.

**D5. Config.** `REDIS_URL` is required by the worker and, once the queue sink is wired, by the API (queue mode). Unset `REDIS_URL` on the API falls back to `stdoutSink` so `make dev` and unit tests need nothing extra. (Same variable as the rate-limit change, so a single Redis URL.)

**D6. Shutdown.** On `SIGTERM`/`SIGINT` the worker calls `worker.close()` (waits for in-flight jobs) then exits. The API closes the queue connection. Nothing more.

**D7. Tests.** Unit: processor (delay range via injected `sleep`/`random`, writes record, propagates failure), queue sink (stub queue receives one job per record with the retry options; rejects when `addBulk` rejects), router (`503` on sink failure, nothing partial reported). Integration against real Redis is optional and skipped unless `REDIS_URL` is set (`describe.skipIf`): enqueue → worker processes → a flaky processor succeeds on attempt 3, and a processor that always fails ends in the failed set after 3 attempts. Manual verification via `make up` + harness.

## Risks / Trade-offs

- [Redis is a single point for ingestion now] → `503` lets clients retry; HA out of scope, documented.
- [At-least-once delivery] → a log may print twice after a worker crash mid-job; documented.
- [Fixed 1 s retry backoff] → simple; exponential is a one-line change if needed.
- [Compose `redis` overlap with the rate-limit change] → either lands first; the other reuses the service and only adds its own env.

## Open Questions

None blocking.
