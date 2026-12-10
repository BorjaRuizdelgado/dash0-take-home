# Observability

The API and the worker emit OpenTelemetry traces. A single trace follows a request from the API through the BullMQ job to the worker.

## What is emitted

- **Trace across API, queue and worker.** `bullmq-otel` propagates the trace context inside the job, so the worker's spans join the API request's trace.
- **HTTP, Express and ioredis spans** from the targeted OpenTelemetry instrumentations (not the full auto-instrumentation bundle).
- **`log.process` span** per record in the worker, with attributes:
  - `log.level` (always set)
  - `log.service` (only when the record has `meta.service`)
  - `queue.depth` (waiting jobs at processing time; omitted if the lookup fails)
  - `worker.retry_count` (the job's attempt number, starting at 0)
- **Failures** are recorded on the `log.process` span as an exception event and an error status, then the job is retried or failed as before.

## Configuration

Configuration uses only the standard `OTEL_*` environment variables. The service adds no settings of its own.

- Telemetry is **off** unless an OTLP endpoint is set: any of `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` must be non-empty.
- `OTEL_SDK_DISABLED=true` turns telemetry off even when an endpoint is set.
- Service names are `log-api` (API) and `log-worker` (worker), set in `docker-compose.yml` through `OTEL_SERVICE_NAME`.
- `OTEL_RESOURCE_ATTRIBUTES` carries `deployment.environment.name`, taken from `DEPLOY_ENV` (default `local`).
- Telemetry failures are logged to stderr and never stop the service: startup and shutdown errors are swallowed, and a failed queue-depth lookup only drops `queue.depth`.

## Where the code lives

- `src/shared/telemetry.ts`: `startTelemetry()` and `shutdownTelemetry()`, which create the NodeSDK when enabled.
- `src/shared/instrument.ts`: starts the SDK on import. It must stay the **first import** in `src/api/index.ts` and `src/worker/index.ts`, because the instrumentations patch express, http and ioredis only when they load.
- `src/shared/queue.ts`: `createQueueTelemetry()`, passed as `telemetry` to every `Queue` and `Worker`.
- `src/worker/processor.ts`: the `log.process` span.

## Tests

```sh
pnpm test                                        # unit tests; Redis-gated tests are skipped
REDIS_URL=redis://localhost:6379 pnpm test       # also runs the queue and tracing integration tests
```

The Redis-gated tests need a Redis instance, for example `make redis`.

## Coming next

Later PRs add the OpenTelemetry Collector and export to Dash0, metrics, and log correlation. Until then, nothing is exported by default: set an OTLP endpoint to send spans to a collector you run.
