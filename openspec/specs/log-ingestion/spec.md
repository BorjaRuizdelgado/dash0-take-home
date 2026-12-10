# log-ingestion Specification

## Purpose
TBD - created by archiving change add-ingestion-foundation. Update Purpose after archive.

## Requirements

### Requirement: Batch ingestion endpoint
The service SHALL expose `POST /logs/json` accepting a JSON array of 1 to N log records, where N is a documented maximum batch size.

#### Scenario: Valid batch accepted
- **WHEN** a client posts a JSON array of valid log records
- **THEN** the service responds `202 Accepted` with a body stating how many records were accepted

#### Scenario: Single-record batch
- **WHEN** a client posts an array containing exactly one valid record
- **THEN** the service responds `202 Accepted` with `accepted: 1`

### Requirement: Log record shape
A log record SHALL be an object with a required `timestamp` (ISO 8601 date-time string), a required `level` (one of `debug`, `info`, `warn`, `error`), a required non-empty `message` string, and an optional `meta` object whose optional `service` field is a string and whose optional `simulateFailure` field is a boolean. Any other top-level field SHALL be rejected.

#### Scenario: Record without meta
- **WHEN** a record has a valid `timestamp`, `level` and `message` and no `meta`
- **THEN** the record is accepted

#### Scenario: Unknown level
- **WHEN** a record has `level: "verbose"`
- **THEN** the batch is rejected with `400`

#### Scenario: Malformed timestamp
- **WHEN** a record has `timestamp: "yesterday"`
- **THEN** the batch is rejected with `400`

#### Scenario: Non-boolean simulateFailure
- **WHEN** a record has `meta.simulateFailure: "yes"`
- **THEN** the batch is rejected with `400`

### Requirement: Atomic batch validation
The service SHALL validate the entire batch before accepting any record. If any record is invalid, the service SHALL accept none and respond `400` with a body that identifies each invalid record by its index and the reason.

#### Scenario: One bad record in a batch
- **WHEN** a batch of three records contains an invalid second record
- **THEN** the response is `400`, the error body references index `1`, and nothing from the batch is written to STDOUT

#### Scenario: Body is not an array
- **WHEN** the body is a JSON object, a string, or an empty array
- **THEN** the response is `400`

#### Scenario: Body is not valid JSON
- **WHEN** the body cannot be parsed as JSON
- **THEN** the response is `400` with a JSON error body (not an HTML error page)

### Requirement: Request size limit
The service SHALL reject request bodies larger than a configured limit with `413`, and batches larger than the maximum batch size with `400`.

#### Scenario: Oversized body
- **WHEN** a request body exceeds the configured size limit
- **THEN** the response is `413` with a JSON error body

### Requirement: Accepted records are emitted to STDOUT
For every accepted record the service SHALL write exactly one line of JSON to STDOUT containing the record's fields, and SHALL NOT write rejected records.

#### Scenario: Records logged
- **WHEN** a valid batch of two records is accepted
- **THEN** STDOUT receives two JSON lines, one per record, each containing the record's `timestamp`, `level`, `message` and `meta`

### Requirement: Consistent JSON error responses
All error responses SHALL be JSON with an `error` message, and unknown routes SHALL respond `404` in the same format.

#### Scenario: Unknown route
- **WHEN** a client requests a path that does not exist
- **THEN** the response is `404` with a JSON body

### Requirement: Queue failure handling
If the queue cannot accept the batch, the service SHALL respond `503` with a JSON error body and SHALL NOT report any record as accepted.

#### Scenario: Queue unavailable
- **WHEN** a client posts a valid batch while the queue is unreachable
- **THEN** the response is `503` and the body contains an `error` message
