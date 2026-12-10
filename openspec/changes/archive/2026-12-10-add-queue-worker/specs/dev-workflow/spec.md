# dev-workflow

## ADDED Requirements

### Requirement: Worker and queue in the local stack
The compose setup SHALL start the queue backend and at least one worker alongside the API, and the Makefile SHALL provide a target to run the worker on the host. `make check` SHALL pass without a running queue backend.

#### Scenario: Stack up
- **WHEN** a developer runs `make up` and posts a valid batch
- **THEN** the worker's logs show each record after its delay

#### Scenario: Check without Redis
- **WHEN** a developer runs `make check` with no Redis available
- **THEN** it passes (queue-backed integration tests are skipped)
