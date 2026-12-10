# observability Specification

## Purpose

Makes the ingestion path observable: one request is traceable from the API through the queue to the worker, and service health metrics reach Dash0 without code changes between environments.

## Requirements

### Requirement: Distributed trace across the queue
A request to `POST /logs` SHALL produce a single trace that contains the API request span, the enqueue span and the worker job span, in that causal order.

#### Scenario: Accepted batch is processed
- **WHEN** a client sends a valid batch and the worker later processes it
- **THEN** the worker's job span has the same trace id as the API request span

#### Scenario: Incoming trace context
- **WHEN** the request carries a W3C `traceparent` header
- **THEN** the API span continues that trace

### Requirement: Per-entry worker span with required attributes
The worker SHALL create one span per log entry, as a child of the trace that enqueued it, carrying the attributes `log.level`, `log.service` (from `meta.service`, or `unknown` when absent), `queue.depth`, `worker.retry_count`, `worker.concurrency` (the configured limit) and `worker.in_flight` (jobs running in this worker process when the entry starts, including itself).

#### Scenario: Entry processed
- **WHEN** the worker picks up a record with level `error` and `meta.service` `disk-monitor`
- **THEN** its span has `log.level=error`, `log.service=disk-monitor`, a numeric `queue.depth`, and `worker.retry_count=0`

#### Scenario: Retried entry
- **WHEN** an entry is processed on its second attempt
- **THEN** its span has `worker.retry_count=1`

#### Scenario: Missing service
- **WHEN** a record has no `meta.service`
- **THEN** the span is still created with `log.service=unknown`

#### Scenario: Concurrent entries
- **WHEN** two entries are being processed at once by a worker with concurrency 5
- **THEN** the second span has `worker.concurrency=5` and `worker.in_flight=2`

### Requirement: Processing failures are recorded on the span
When processing an entry fails, the worker SHALL set the span status to error and record the exception on it; each retry attempt SHALL have its own span.

#### Scenario: Failure then retry
- **WHEN** processing throws on the first attempt
- **THEN** that span has error status and an exception event, and the next attempt produces a new span with an incremented `worker.retry_count`

### Requirement: Telemetry is configured by environment only
Both services SHALL be configured via standard `OTEL_*` variables, identify themselves with distinct `service.name` values, and SHALL start normally with telemetry disabled when `OTEL_SDK_DISABLED=true` or no exporter endpoint is set.

#### Scenario: No endpoint configured
- **WHEN** a service starts without an OTLP endpoint
- **THEN** it serves traffic normally and does not retry exports against a default endpoint noisily

#### Scenario: Telemetry failure
- **WHEN** the collector is unreachable
- **THEN** ingestion responses and worker processing are unaffected

### Requirement: Service metrics
The system SHALL emit metrics for records accepted, queue depth, jobs processed, jobs in flight, and job duration and failures, in addition to HTTP and runtime metrics.

#### Scenario: Batch accepted
- **WHEN** an API replica accepts a batch of N records
- **THEN** the accepted-records counter increases by N

#### Scenario: Job fails
- **WHEN** a worker job throws
- **THEN** the failed-jobs counter increases

#### Scenario: Job succeeds
- **WHEN** a worker job completes
- **THEN** the processed-jobs counter increases and the in-flight counter returns to its previous value

### Requirement: Log correlation
Application log lines written while a span is active SHALL include `trace_id` and `span_id`.

#### Scenario: Log inside a request
- **WHEN** the API logs while handling a request
- **THEN** the JSON line contains that request's trace id

### Requirement: Export to Dash0 without committed secrets
The compose stack SHALL export telemetry to Dash0 through a collector using a token and endpoint read from an untracked `.env`; the repository SHALL contain only `.env.example` with placeholders.

#### Scenario: Stack started with credentials
- **WHEN** `.env` holds a valid token and endpoint and `make up` runs
- **THEN** traces and metrics from api, worker and the collector's infra receivers appear in Dash0

#### Scenario: Stack started without credentials
- **WHEN** `.env` is absent
- **THEN** `make up` still starts the stack and the collector logs telemetry locally instead of exporting

### Requirement: Failed-records counter
The worker SHALL emit a counter that increases by one for each record whose last allowed attempt fails, with a `log.level` attribute. Earlier failed attempts SHALL NOT increase it. The existing failed-jobs counter SHALL keep counting every failed attempt.

#### Scenario: Record exhausts its retries
- **WHEN** a record with `meta.simulateFailure: true` fails all 4 attempts
- **THEN** the failed-records counter increases by exactly 1 and the failed-jobs counter increases by 4

#### Scenario: Record succeeds on a retry
- **WHEN** a record fails its first attempt and succeeds on the second
- **THEN** the failed-records counter does not change and the failed-jobs counter increases by 1

### Requirement: API span count independent of batch size
The number of spans the API records for one `POST /logs/json` request SHALL NOT grow with the number of records in the batch. The API SHALL NOT record a span per queue-backend command. The enqueue SHALL still appear as one producer span in the request's trace, and the worker SHALL keep recording its queue-backend command spans.

#### Scenario: Large batch
- **WHEN** a client posts a valid batch of 1000 records in queue mode
- **THEN** the request's trace contains the same API spans as for a batch of 1 record (HTTP, Express and one enqueue producer span), and no per-record or per-command queue-backend spans

#### Scenario: Worker command spans kept
- **WHEN** the worker processes a record
- **THEN** its trace still contains the worker's queue-backend command spans under the job's consumer span
