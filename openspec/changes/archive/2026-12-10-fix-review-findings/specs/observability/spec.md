# Spec Delta

## ADDED Requirements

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
