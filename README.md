# Log Ingestion Service - Borja Ruizdelgado

> *Disclaimer:* human generated READMEs might contain mistakes.

## Problem Statement

We need a service that ingests structured logs over HTTP. The service authenticates them, rate-limits each API key, validates each batch and queues the records. A background worker processes them with concurrency and retries. Both services are instrumented with OpenTelemetry and export to Dash0. Full brief: [docs/statement.md](docs/statement.md).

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
| `202` | Batch accepted and enqueued|
| `400` | Invalid batch. Nothing is accepted |
| `401` | Missing, malformed or unknown API key |
| `413` | Body too long |
| `429` | Rate limit exceeded |
| `503` | Queue full retry later or Redis unavailable |

A batch of records ranges from 1 to `MAX_BATCH_SIZE` records. Each record needs `timestamp`, `level` and `message`; `meta` is optional.

## Authentication

`/logs/*` requires `Authorization: Bearer <api-key>`. The key is checked before the body is parsed. Keys are loaded from `config/service.json` into an in-memory store that keeps only SHA-256 digests. The store is accessed through the `KeyStore` interface (`src/api/auth/keyStore.ts`), so a persistent store can replace it without touching the middleware. Just one key for development purposes so far: `dev-key-change-me`.

## Rate Limiting

**Fixed window per API key**: 10 requests per second by default using a bucket strategy. The limiter runs after auth, so unauthenticated requests are never counted. Excess requests get `429` with `RateLimit` and `Retry-After` headers.

- Counters live in Redis, so the limit is shared by all API replicas.
- If Redis errors, the limiter lets the request through and logs the error.

## Observability

The API (`log-api`) and the worker (`log-worker`) use the OpenTelemetry Node SDK and send traces and metrics over OTLP to the `otel-collector` container.

- **Traces**: the trace context travels inside each BullMQ job, so one trace covers the HTTP request, adding it to the queue and processing it in the worker, effectively achieving distributed tracing.
- **Metrics**: `queue.depth`, `records.accepted`, `jobs.processed`, `jobs.failed` (per attempt) and `records.failed` (retries exhausted) counters, `jobs.in_flight` and `job.duration`. The collector also polls Redis and per-container Docker stats. The API reports the queue depth.
- **Logs**: application log lines include `trace_id` and `span_id`.

Setup: by default the collector uses `collector/local.yaml` and only prints telemetry. To export to Dash0:

```sh
cp .env.example .env
make up
make harness
```

Telemetry is off when no `OTEL_EXPORTER_OTLP_*ENDPOINT` is set.

## Queue and Worker

The API enqueues one BullMQ job per record on Redis and answers `202` only after it succeeds succeeds. If the waiting count is at or above `MAX_QUEUE_DEPTH` it answers `503 Queue full` and enqueues nothing. In a production scenario, the worker pods should scale based on queue pressure metrics and alert when reaching a critical status. Redis commands in the API time out after 2 s, so an unresponsive Redis gives `503` instead of a hung request.

The worker pulls jobs, waits a random 1 to 5 s per record, and writes the record as a JSON line to STDOUT.

- Concurrency: `WORKER_CONCURRENCY` jobs per worker process.
- Retries: 4 attempts in total (1 try + 3 retries), fixed 1 s backoff.
- Forced failures: `"meta": {"simulateFailure": true}` fails every attempt for that record. `WORKER_FAILURE_RATE` fails that share of attempts so we can simulate all scenarios.
- Shutdown: on `SIGTERM` the worker finishes in-flight jobs. Jobs from a killed worker are picked up again after BullMQ's stalled-job check.
- Scaling: `make scale N=3 W=2` runs three API replicas and two workers.

## Request Harness and UI

A set of scenarios (valid, invalid requests, auth failures, oversized bodies, a rate-limit burst, a forced failure) are checked against their expected status codes. Scenarios are data in `harness/scenarios.ts`, and `make check` runs them against the app.

- `make harness`: runs all scenarios.
- `make harness-ui`: a local page at http://127.0.0.1:4000 to run all or single scenarios, see expected vs. actual status and errors, and inspect each request as raw HTTP.
- **Simulate traffic** (UI): sends a steady stream of random, realistic batches (several services, mixed levels, about 1% forced failures) at a set rate of 0.2 to 5 requests/s, with live counts by status and level.

## Known limitations

See [docs/known-issues.md](docs/known-issues.md): at-least-once delivery, partial enqueue on Redis failure, Redis as a single point of failure, and a queue-depth check that can overshoot across replicas.

## Quick Start

Requires Node 20, pnpm 9 and Docker. Run `make help` to list the targets.

```sh
make install          
make check            
make test-integration 
make dev              
make up               
make scale N=3        
make logs             
make harness          
make harness-ui       
make down             
make otel-validate    
```

Send a batch:

```sh
curl -X POST http://localhost:8080/logs/json \
  -H 'Authorization: Bearer dev-key-change-me' \
  -H 'content-type: application/json' \
  -d '[{"timestamp":"2024-11-01T12:00:00Z","level":"info","message":"hello"}]'
```

## How was the project delivered

Built with Claude Code using [OpenSpec](https://github.com/Fission-AI/OpenSpec), a spec-driven workflow. Each feature went through the same loop:

1. **Propose**: used Sonnet to layout the spec and went back and forth to aling with my thoughts and preferences.
2. **Apply**: prompted a Sonnet agent to orquestrate and review sub agents to deliver the PRs using an inexpensive Haiku model.
3. **Archive**: once merged, the spec was closed and serves as future documentation.

The total cost of developing this project is around 1EUR or around 10% of 1 week worth of claude code pro subscription aka (21EUR/4)*.10.
Relying on a smarter model to plan ahead and use cheaper subagents with clean context proofs plenty of software can be delivered fast and efficiently.


