# Spec Delta

## MODIFIED Requirements

### Requirement: Request size limit
The service SHALL reject request bodies larger than a configured limit with `413`, and batches larger than the maximum batch size with `400`. The `413` SHALL have a JSON error body whether the request reaches the service directly or through the compose load balancer.

#### Scenario: Oversized body
- **WHEN** a request body exceeds the configured size limit
- **THEN** the response is `413` with a JSON error body

#### Scenario: Oversized body through the load balancer
- **WHEN** a client sends a body larger than 1 MiB to `http://localhost:8080/logs/json` in the compose stack
- **THEN** the response is `413` with `content-type: application/json` and a JSON body containing an `error` message, not an HTML page

### Requirement: Queue failure handling
If the queue cannot accept the batch, the service SHALL respond `503` with a JSON error body and SHALL NOT report any record as accepted. Because the records of a batch are not enqueued atomically, a `503` MAY follow a partial enqueue: records already queued are processed, and a client that retries the batch can cause them to be processed twice. This SHALL be documented as a known issue.

#### Scenario: Queue unavailable
- **WHEN** a client posts a valid batch while the queue is unreachable
- **THEN** the response is `503` and the body contains an `error` message

#### Scenario: Queue fails part-way through a batch
- **WHEN** the queue fails after some records of a valid batch were enqueued
- **THEN** the response is `503`, the records already enqueued are still processed, and `docs/known-issues.md` describes this and the duplicate-on-retry it causes

## ADDED Requirements

### Requirement: Bounded response time when the queue does not answer
In queue mode, when the queue backend is connected but does not answer a command within 2 seconds, the service SHALL fail that command. A valid batch SHALL then get the JSON `503` queue-unavailable response, and the rate-limit check SHALL let the request through as it does on other store errors. This bound SHALL NOT apply to the worker.

#### Scenario: Queue backend stops answering
- **WHEN** the queue backend stops answering while staying connected, and a client posts a valid batch
- **THEN** the service responds `503` with a JSON `error` body within 5 seconds of receiving the request, not an HTML gateway timeout

#### Scenario: Queue backend recovers
- **WHEN** the queue backend answers again
- **THEN** the next valid batch is accepted with `202` without restarting the service

### Requirement: Queue-full backpressure
In queue mode the service SHALL check the number of records waiting in the queue before enqueuing a valid batch. If it is at or above `MAX_QUEUE_DEPTH` (default 10000), the service SHALL respond `503` with a JSON `error` body and a `Retry-After` header, and SHALL NOT enqueue any record of the batch. `MAX_QUEUE_DEPTH=0` SHALL disable the check.

#### Scenario: Queue full
- **WHEN** the waiting depth is 10000 and `MAX_QUEUE_DEPTH` is unset, and a client posts a valid batch
- **THEN** the response is `503` with a `Retry-After` header and an `error` message saying the queue is full, and the queue depth does not change

#### Scenario: Queue below the limit
- **WHEN** the waiting depth is below `MAX_QUEUE_DEPTH` and a client posts a valid batch
- **THEN** the response is `202` and every record is enqueued

#### Scenario: Check disabled
- **WHEN** `MAX_QUEUE_DEPTH=0`
- **THEN** valid batches are enqueued whatever the queue depth

#### Scenario: Invalid batch while the queue is full
- **WHEN** the queue is full and a client posts an invalid batch
- **THEN** the response is `400` with the validation details, not `503`

### Requirement: Validated API configuration
The API SHALL refuse to start, exiting non-zero with a message naming the variable and its value, when `PORT`, `BODY_LIMIT_BYTES`, `MAX_BATCH_SIZE` or `MAX_QUEUE_DEPTH` is set but is not an integer in range. `PORT` SHALL be 1–65535, `MAX_QUEUE_DEPTH` SHALL be 0 or more, and the others SHALL be 1 or more. Unset or empty variables SHALL use their defaults.

#### Scenario: Non-numeric value
- **WHEN** the API starts with `MAX_BATCH_SIZE=abc`
- **THEN** it exits with a non-zero code and logs an error naming `MAX_BATCH_SIZE` and `abc`

#### Scenario: Out-of-range port
- **WHEN** the API starts with `PORT=70000`
- **THEN** it exits with a non-zero code and logs an error naming `PORT`

#### Scenario: Partly numeric value
- **WHEN** the API starts with `BODY_LIMIT_BYTES=10kb`
- **THEN** it refuses to start instead of reading the value as 10

#### Scenario: Defaults
- **WHEN** none of these variables are set
- **THEN** the API starts with port 3003, a 1 MiB body limit, a maximum batch size of 1000 and a maximum queue depth of 10000

### Requirement: API clean shutdown
On `SIGTERM` or `SIGINT` the API SHALL stop accepting new connections, let requests in progress finish (for at most 5 seconds), then close the queue connection and exit with code 0. A second signal received during shutdown SHALL NOT start a second shutdown.

#### Scenario: Request in progress during shutdown
- **WHEN** the API receives `SIGTERM` while a valid batch is being enqueued
- **THEN** that request completes with `202` and its records are on the queue before the process exits

#### Scenario: Repeated signal
- **WHEN** the API receives `SIGTERM` and then `SIGINT` before it has exited
- **THEN** it logs one shutdown and exits once with code 0
