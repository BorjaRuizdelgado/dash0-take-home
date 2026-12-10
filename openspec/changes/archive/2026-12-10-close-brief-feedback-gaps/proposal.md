# Proposal

## Why

Agent0 (Dash0) reviewed the telemetry from a `make harness` run and found gaps in both the brief and the reference solution:

- No job ever failed, so retries, error spans and recorded exceptions were never exercised, and the failure tiles read 0.
- `log.service` was absent on 93 of 111 processed entries, because most payloads have no `meta.service`, and the brief does not say what to do then.
- Nothing measures the concurrency limit.
- The brief never asks for metrics, so queue depth is only visible as a span attribute.
- The brief does not say how to answer a partly valid batch, and does not ask for trace context to cross the queue.

## What Changes

- Worker can fail on purpose: a record with `meta.simulateFailure: true` fails every attempt, and `WORKER_FAILURE_RATE` (0–1, default 0) fails a random share of attempts. Failures go through the normal retry path.
- Retries match the brief: `attempts: 4` (1 try plus 3 retries) instead of 3 attempts in total.
- `log.service` defaults to `unknown` when the record has no `meta.service`.
- `log.process` spans carry `worker.concurrency` (configured limit) and `worker.in_flight` (jobs running in this worker process, including this one).
- New metrics: `jobs.processed` counter and `jobs.in_flight` up-down counter.
- Harness gets a `simulated failure` scenario.
- Brief (`docs/statement.md`): meta is optional and `log.service` defaults to `unknown`; partly valid batches are rejected whole with per-entry errors; trace context must cross the queue; failures must be triggerable on purpose; metrics are required alongside traces.
- Docs note that 401/429 rejections are recorded on the `/logs` mount, not `/logs/json`.

## Capabilities

### Modified Capabilities
- `observability`: default `log.service`, concurrency attributes, new metrics.
- `log-queue`: triggerable failures.
- `log-ingestion`: optional `meta.simulateFailure` boolean.

## Impact

- Code: `src/worker/processor.ts`, `src/worker/config.ts`, `src/worker/index.ts`, `src/shared/metrics.ts`, `src/shared/logRecord.ts`, harness scenarios.
- Config: `WORKER_FAILURE_RATE` in compose (default `0`).
- Docs: `docs/statement.md`, `docs/observability.md`, README.
