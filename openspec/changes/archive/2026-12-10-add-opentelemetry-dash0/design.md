# Design

## Context

Node 20 / TypeScript, two processes (`src/api`, `src/worker`) sharing `src/shared`, run on docker compose (nginx → N api → Redis ← M workers). Logs are hand-written JSON lines. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:** minimal-code end-to-end tracing, a handful of useful metrics, secrets-safe Dash0 export, testable without a backend.

**Non-Goals:** Kubernetes/Istio, custom sampling, dashboards as code, replacing the existing logger.

## Decisions

- **One bootstrap module, loaded first.** `src/shared/telemetry.ts` starts `NodeSDK` and is imported as the first line of each entrypoint (`--import`-free, so `tsx`, `node dist` and tests behave the same). Service name via `OTEL_SERVICE_NAME` set per compose service. Alternative: `node --require` flag; rejected, harder to follow in `make dev`.
- **Standard env config, no custom config layer.** `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SDK_DISABLED`, `OTEL_RESOURCE_ATTRIBUTES`. Nothing Dash0-specific in app code.
- **Apps talk to a local Collector, not Dash0 directly.** The collector holds the token, batches/retries, and gives us `docker_stats` and `redis` receivers for infra metrics. Alternative: export direct from apps; simpler but no infra metrics and the token would be in every service's env.
- **Targeted instrumentations** (http, express, ioredis) instead of `auto-instrumentations-node` (large, noisy fs/dns spans).
- **Queue propagation with `bullmq-otel`** (`telemetry: new BullMQOtel(...)` on `Queue` and `Worker`). It injects/extracts trace context in job options and creates producer/consumer spans. Alternative: hand-rolled `traceparent` in job data; more code to own and test.
- **Per-entry span:** `bullmq-otel` creates the consumer span per job; the processor adds the required attributes (`queue.depth` read via `queue.getJobCounts` on the job's queue, `worker.retry_count` = `job.attemptsMade`) and wraps work so errors call `recordException` + error status. Each retry is a separate job attempt, hence a separate span. Uses `@opentelemetry/sdk-node` as the statement requires.
- **Metrics:** `records.accepted` counter (router), `queue.depth` observable gauge (api, `queue.getJobCounts`), `job.duration` histogram + `jobs.failed` counter (worker processor). Names kept in one `metrics.ts`.
- **Log correlation:** the existing `log()` helpers read `trace.getActiveSpan()` and add `trace_id`/`span_id`. No logging library.
- **Tests:** in-memory span/metric exporters from the SDK; unit-test propagation (producer → consumer shares trace id, using a Redis-free fake or the existing queue integration test), metrics increments, log fields. The collector config is validated with `otelcol validate` in a `make` target (docker).
- **Infra metrics scope:** `docker_stats` (container CPU/mem, a stand-in for pod status on compose), `redis` receiver, and nginx via `stub_status` only if trivial. Request rates come from HTTP server metrics. Pod/Istio telemetry is Kubernetes-only; documented as follow-up (Dash0 operator).
- **Dash0 export:** OTLP gRPC with `Authorization: Bearer ${DASH0_AUTH_TOKEN}` and `${DASH0_ENDPOINT}` (region-specific; confirm in Dash0 docs while implementing).

## Risks / Trade-offs

- Token exposed in chat → rotate it; `.env` is gitignored, `.env.example` has placeholders.
- Instrumentation load order bugs (ESM/CJS patching) → entrypoint import order covered by a smoke test that asserts an express span is produced.
- `docker_stats` needs the Docker socket mounted read-only → dev/demo only, documented.
- `bullmq-otel` version compatibility with bullmq 6 → verify in task 1.1; fall back to manual propagation if incompatible.
