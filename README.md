# Log ingestion service - Borja Ruizdelgado

## Problem statement

Clients send batches of structured logs over HTTP. The service authenticates them, rate-limits each API key, validates each batch and queues the records. A background worker processes them with concurrency and retries. Both services are instrumented with OpenTelemetry and export to Dash0. Full brief: [docs/statement.md](docs/statement.md).

## Design

```mermaid
flowchart LR
    client[Client] -->|POST /logs/json| nginx[nginx :8080]
    nginx --> api[api replicas]
    api -->|addBulk, one job per record| redis[(Redis)]
    api <-->|rate-limit counters| redis
    redis -->|BullMQ jobs| worker[worker replicas]
    worker -->|JSON line| stdout[STDOUT]
    api -->|OTLP| otel[otel-collector]
    worker -->|OTLP| otel
    otel -.->|polls metrics| redis
    otel -->|OTLP gRPC| dash0[Dash0]
```

Request path in the API: auth → rate limit → JSON body parse → validation → queue depth check → enqueue.

| Status | When |
| --- | --- |
| `202` | Batch accepted and enqueued: `{"accepted": n}` |
| `400` | Invalid batch. Nothing is accepted; `details` lists each error by record `index` |
| `401` | Missing, malformed or unknown API key |
| `413` | Body over `BODY_LIMIT_BYTES` |
| `429` | Rate limit exceeded |
| `503` | Queue full (`Retry-After: 5`) or Redis unavailable |

A batch of records ranges from 1 to `MAX_BATCH_SIZE` records (default 1000). Each record needs `timestamp`, `level` and `message`; `meta` and `meta.service` are optional.

## Authentication

`/logs/*` requires `Authorization: Bearer <api-key>`. The key is checked before the body is parsed. Keys are loaded from `config/service.json` into an in-memory store that keeps only SHA-256 digests. The store is accessed through the `KeyStore` interface (`src/api/auth/keyStore.ts`), so a persistent store can replace it without touching the middleware. The committed `dev-key-change-me` is for local use only.

## Rate limiting

Fixed window per API key: 10 requests per second by default, set in `config/service.json` (`rateLimit.limit`, `rateLimit.windowMs`). The limiter runs after auth, so unauthenticated requests are never counted. Excess requests get `429` with `RateLimit` and `Retry-After` headers.

- With `REDIS_URL` set (compose), counters live in Redis, so the limit is shared by all API replicas.
- Without it, counters are in process memory.
- If Redis errors, the limiter lets the request through (fails open) and logs the error.
- A fixed window can admit up to 2x the limit across a window boundary.

## Observability

The API (`log-api`) and the worker (`log-worker`) use the OpenTelemetry Node SDK and send traces and metrics over OTLP to the `otel-collector` container.

- **Traces**: the trace context travels inside each BullMQ job, so one trace covers the HTTP request, the `addBulk` producer span and a `log.process` span per record in the worker. `log.process` carries `log.level`, `log.service` (`unknown` if missing), `queue.depth`, `worker.retry_count`, `worker.concurrency` and `worker.in_flight`. Failed attempts set the span status to error and record the exception.
- **Metrics** (`src/shared/metrics.ts`): `queue.depth` gauge, `records.accepted`, `jobs.processed`, `jobs.failed` (per attempt) and `records.failed` (retries exhausted) counters, `jobs.in_flight` and `job.duration`. The collector also polls Redis and per-container Docker stats. Every API replica reports the global `queue.depth`, so aggregate it with `max`.
- **Logs**: application log lines include `trace_id` and `span_id`.

Setup: by default the collector uses `collector/local.yaml` and only prints telemetry. To export to Dash0:

```sh
cp .env.example .env   # set DASH0_ENDPOINT and DASH0_AUTH_TOKEN; keep OTEL_COLLECTOR_CONFIG=dash0.yaml
make up
make harness
```

Only the collector reads the token. Telemetry is off when no `OTEL_EXPORTER_OTLP_*ENDPOINT` is set (for example `make dev`).

Verified in Dash0 on 2026-12-10 (`make scale N=3 W=2`, then `WORKER_FAILURE_RATE=0.3 make up`, each with `make harness`): a single trace runs from `POST /logs/json` (`log-api`) through `addBulk` to `log.process` (`log-worker`). Failed attempts show as `ERROR` spans with an exception event, and a forced-failure record produced four of them with `worker.retry_count` 0 to 3. Metrics reconciled: `records.accepted` 78 = `jobs.processed` 74 + 4 records in the failed set.

## Request harness and UI

A set of named request scenarios (valid batches, invalid payloads, auth failures, oversized bodies, a rate-limit burst, a forced failure) checked against their expected status codes. Scenarios are data in `harness/scenarios.ts`, and `make check` runs them against the app.

- `make harness`: runs all scenarios (or one with `SCENARIO="<name>"`), prints PASS/FAIL per scenario, and exits non-zero on any failure. `BASE_URL` and `API_KEY` set the target.
- `make harness-ui`: a local page at http://127.0.0.1:4000 to run all or single scenarios, see expected vs. actual status and errors, and inspect each request as raw HTTP. The base URL and API key can be edited per run.
- **Simulate traffic** (UI): sends a steady stream of random, realistic batches (several services, mixed levels, about 1% forced failures) at a set rate of 0.2 to 5 requests/s, with live counts by status and level. It keeps running when the tab is closed, which is useful for producing telemetry in Dash0.

The UI binds to localhost, has no auth, and is not part of the compose stack.

## Queue and worker

The API enqueues one BullMQ job per record on Redis and answers `202` only after the enqueue succeeds. If the waiting count is at or above `MAX_QUEUE_DEPTH` (default 10000, `0` disables), it answers `503 Queue full` and enqueues nothing. Redis commands in the API time out after 2 s, so an unresponsive Redis gives `503` instead of a hung request.

The worker pulls jobs, waits a random 1 to 5 s per record, and writes the record as a JSON line to STDOUT.

- Concurrency: `WORKER_CONCURRENCY` jobs per worker process (default 5).
- Retries: 4 attempts in total (1 try + 3 retries), fixed 1 s backoff. The last 1000 failed jobs are kept in BullMQ's failed set.
- Forced failures: `"meta": {"simulateFailure": true}` fails every attempt for that record. `WORKER_FAILURE_RATE` (0 to 1) fails that share of attempts.
- Shutdown: on `SIGTERM` the worker finishes in-flight jobs. Jobs from a killed worker are picked up again after BullMQ's stalled-job check (about 30 s).
- Scaling: `make scale N=3 W=2` runs three API replicas and two workers.

## Known limitations

See [docs/known-issues.md](docs/known-issues.md): at-least-once delivery, partial enqueue on Redis failure, Redis as a single point of failure, and a queue-depth check that can overshoot across replicas.

## Quick start

Requires Node 20, pnpm 9 and Docker (for `make up` and `make test-integration`). All day-to-day work goes through the Makefile. Run `make help` to list the targets.

```sh
make install          # install dependencies (frozen lockfile)
make check            # lint + typecheck + tests
make test-integration # tests against a throwaway Redis in Docker on localhost:6390 (no skipped files)
make dev              # run on the host in watch mode (http://localhost:3003)
make up               # build and start api, worker, redis, otel-collector + nginx (http://localhost:8080)
make scale N=3        # run three api replicas behind nginx and three workers (W=<n> sets workers)
make logs             # follow container logs (Ctrl-C to stop)
make harness          # send the request scenarios to http://localhost:8080
make harness-ui       # request harness page on http://127.0.0.1:4000
make down             # stop and remove the compose stack
make otel-validate    # validate the OpenTelemetry Collector configs (needs docker)
```

Send a batch:

```sh
curl -X POST http://localhost:8080/logs/json \
  -H 'Authorization: Bearer dev-key-change-me' \
  -H 'content-type: application/json' \
  -d '[{"timestamp":"2024-11-01T12:00:00Z","level":"info","message":"hello"}]'
```

## How it was developed

Built with Claude Code using [OpenSpec](https://github.com/Fission-AI/OpenSpec), a spec-driven workflow. Each feature went through the same loop:

1. **Propose**: a change folder with `proposal.md` (why and scope), `design.md` (decisions and trade-offs), delta specs (requirements with scenarios) and `tasks.md` (small, ordered tasks).
2. **Apply**: tasks implemented one at a time, each with tests, and ticked off in `tasks.md`. Larger changes were split into one PR per task group.
3. **Archive**: once merged, the change moved to `openspec/changes/archive/` and its delta specs were merged into `openspec/specs/`.

`openspec/specs/` is the current spec of the system, one folder per capability: `log-ingestion`, `api-auth`, `rate-limiting`, `log-queue`, `observability` and `dev-workflow`. The archive holds the eight changes, from `add-ingestion-foundation` to `fix-review-findings`. The last one came from reviewing the finished service against the brief.
