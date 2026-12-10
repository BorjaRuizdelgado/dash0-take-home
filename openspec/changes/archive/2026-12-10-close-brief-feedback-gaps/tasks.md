# Tasks

## 1. Worker

- [x] 1.1 Add `meta.simulateFailure` (optional boolean) to the record schema
- [x] 1.2 Processor: fail on `meta.simulateFailure` and on `failureRate`; tests for both and for the default path
- [x] 1.3 Processor: `log.service` defaults to `unknown`; `worker.concurrency` and `worker.in_flight` attributes; tests
- [x] 1.4 Metrics: `jobs.processed` and `jobs.in_flight`; tests
- [x] 1.5 `WORKER_FAILURE_RATE` config with validation; wire it and the concurrency into the worker; add it to compose

## 2. Harness and docs

- [x] 2.1 Add a `simulated failure` harness scenario
- [x] 2.2 Update `docs/statement.md` (meta optional, partial batches, trace context, failure triggers, metrics)
- [x] 2.3 Update `docs/observability.md` and README (attributes, metrics, failure triggers, `/logs` route on 401/429)
- [x] 2.4 `make check` passes
