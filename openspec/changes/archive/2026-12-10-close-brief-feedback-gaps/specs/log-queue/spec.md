## MODIFIED Requirements

### Requirement: Retries
If processing a record fails, it SHALL be retried up to 3 times, for up to 4 attempts in total. After the last failed attempt the record SHALL be kept as failed and not retried again.

#### Scenario: Succeeds on retry
- **WHEN** processing fails three times and succeeds on the fourth attempt
- **THEN** the record is processed exactly once successfully

#### Scenario: Exhausted retries
- **WHEN** processing fails on all 4 attempts
- **THEN** the record is marked failed, its last span has `worker.retry_count=3`, and no further attempt is made

## ADDED Requirements

### Requirement: Triggerable processing failures
The worker SHALL fail an attempt on purpose when the record has `meta.simulateFailure: true`, and SHALL fail each attempt with probability `WORKER_FAILURE_RATE` (a number from 0 to 1, default 0). Simulated failures SHALL follow the normal retry path and SHALL NOT write the record.

#### Scenario: Forced failure
- **WHEN** a record with `meta.simulateFailure: true` is processed
- **THEN** all 4 attempts fail, each with an error span, and the record ends in the failed set

#### Scenario: Failure rate
- **WHEN** `WORKER_FAILURE_RATE=1`
- **THEN** every attempt fails

#### Scenario: Invalid rate
- **WHEN** `WORKER_FAILURE_RATE` is not a number between 0 and 1
- **THEN** the worker refuses to start
