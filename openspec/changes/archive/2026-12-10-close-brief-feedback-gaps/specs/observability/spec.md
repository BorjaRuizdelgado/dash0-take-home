## MODIFIED Requirements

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
