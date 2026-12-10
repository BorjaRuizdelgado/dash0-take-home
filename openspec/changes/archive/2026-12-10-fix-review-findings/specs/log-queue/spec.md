# Spec Delta

## ADDED Requirements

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
