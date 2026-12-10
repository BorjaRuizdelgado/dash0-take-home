# log-ingestion

## ADDED Requirements

### Requirement: Queue failure handling
If the queue cannot accept the batch, the service SHALL respond `503` with a JSON error body and SHALL NOT report any record as accepted.

#### Scenario: Queue unavailable
- **WHEN** a client posts a valid batch while the queue is unreachable
- **THEN** the response is `503` and the body contains an `error` message
