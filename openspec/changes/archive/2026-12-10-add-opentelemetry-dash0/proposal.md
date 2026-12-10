# Proposal

## Why

The service (API → Redis/BullMQ → worker) has no tracing or metrics, so a single ingestion call cannot be followed across processes. Dash0 is the target backend; this layer makes one request visible end to end and shows how the stack is behaving.

## What Changes

- Add OpenTelemetry SDK bootstrap to `api` and `worker` (traces, metrics, trace-correlated JSON logs), configured only through standard `OTEL_*` env vars.
- Auto-instrument HTTP/Express/ioredis; propagate trace context through the queue with `bullmq-otel` so the worker span joins the API request trace.
- Add a few business metrics: records accepted, queue depth, job duration/failures.
- Add an OpenTelemetry Collector to docker compose that receives OTLP from api/worker, adds container and Redis metrics, and exports to Dash0. The Dash0 token and endpoint come from an untracked `.env`.
- Makefile/docs: telemetry on/off, `make up` with Dash0, short `docs/observability.md`.
- Delivered as 4 small PRs (see tasks).
- Out of scope: Kubernetes pod status and Istio (the stack runs on docker compose, there are no pods; documented as a follow-up with the Dash0 operator), alerting/dashboards-as-code, sampling tuning, logs export via OTLP.

## Capabilities

### New Capabilities
- `observability`: traces, metrics and log correlation emitted by api and worker, exported to Dash0.

### Modified Capabilities
None.

## Impact

- Code: new `src/shared/telemetry.ts` (bootstrap), small edits in `src/api/index.ts`, `src/worker/index.ts`, queue creation, log helpers.
- Deps: `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node` (or the three targeted instrumentations), `@opentelemetry/exporter-*-otlp-*`, `@opentelemetry/api`, `bullmq-otel`.
- Infra: `otel-collector` service + `otel-collector.yaml`, `.env.example`, compose env vars.
- Secret: the Dash0 token pasted in chat must be treated as exposed and rotated; it is never committed.
