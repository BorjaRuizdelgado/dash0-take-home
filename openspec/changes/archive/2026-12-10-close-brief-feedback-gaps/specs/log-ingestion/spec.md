## MODIFIED Requirements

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
