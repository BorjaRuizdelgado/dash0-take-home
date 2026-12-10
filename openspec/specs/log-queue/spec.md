# log-queue Specification

## Purpose
TBD - created by archiving change add-queue-worker. Update Purpose after archive.

## Requirements

### Requirement: Accepted records are queued
The service SHALL place each record of an accepted batch on a shared queue as an independent unit of work before responding `202`.

#### Scenario: Batch queued
- **WHEN** a client posts a valid batch of three records
- **THEN** three units of work are on the queue and the response is `202` with `accepted: 3`

#### Scenario: Queue survives API restart
- **WHEN** records are queued and the API restarts before they are processed
- **THEN** a worker still processes them

### Requirement: Worker retrieves and processes records
A worker service SHALL pull records from the queue, wait a random delay between 1 and 5 seconds per record, then write the record to STDOUT as one JSON line.

#### Scenario: Record processed
- **WHEN** a record is on the queue and a worker is running
- **THEN** the record appears on the worker's STDOUT after a delay of 1 to 5 seconds

### Requirement: Bounded concurrency
A worker SHALL process at most 5 records at the same time (configurable).

#### Scenario: Burst of records
- **WHEN** 20 records are queued
- **THEN** no more than 5 are being processed at any moment and all 20 are eventually processed

### Requirement: Retries
If processing a record fails, it SHALL be retried up to 3 times, for up to 4 attempts in total. After the last failed attempt the record SHALL be kept as failed and not retried again.

#### Scenario: Succeeds on retry
- **WHEN** processing fails three times and succeeds on the fourth attempt
- **THEN** the record is processed exactly once successfully

#### Scenario: Exhausted retries
- **WHEN** processing fails on all 4 attempts
- **THEN** the record is marked failed, its last span has `worker.retry_count=3`, and no further attempt is made

### Requirement: Clean shutdown
On `SIGTERM` or `SIGINT` the worker SHALL stop taking new records, finish those in progress, then exit.

#### Scenario: Stop during processing
- **WHEN** the worker receives `SIGTERM` while records are in progress
- **THEN** it exits with code 0 after the in-progress records complete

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

### Requirement: Validated worker concurrency
The worker SHALL refuse to start, exiting non-zero with a message naming `WORKER_CONCURRENCY` and its value, when `WORKER_CONCURRENCY` is set but is not an integer of 1 or more. Unset or empty, it SHALL default to 5.

#### Scenario: Non-numeric concurrency
- **WHEN** the worker starts with `WORKER_CONCURRENCY=abc`
- **THEN** it exits with a non-zero code and logs an error naming `WORKER_CONCURRENCY` and `abc`

#### Scenario: Zero concurrency
- **WHEN** the worker starts with `WORKER_CONCURRENCY=0`
- **THEN** it refuses to start

#### Scenario: Default concurrency
- **WHEN** `WORKER_CONCURRENCY` is not set
- **THEN** the worker processes at most 5 records at a time
