# dev-workflow Specification

## Purpose
TBD - created by archiving change add-ingestion-foundation. Update Purpose after archive.

## Requirements

### Requirement: Enforced code-quality limits
The project SHALL provide a lint command that fails on violations of the recommended TypeScript rules and on these limits: cyclomatic complexity above 10, function length above 40 lines, file length above 150 lines, nesting depth above 3, and more than 4 parameters per function.

#### Scenario: Over-complex function
- **WHEN** a function exceeds the complexity limit
- **THEN** the lint command exits non-zero and names the rule

#### Scenario: Clean tree
- **WHEN** the lint command runs on a conforming tree
- **THEN** it exits zero

### Requirement: Single entry point via Makefile
The project SHALL provide a Makefile with a target for each of: installing dependencies, running in dev mode, running the built service, lint, typecheck, tests, a combined `check` (lint + typecheck + tests), starting and stopping the compose stack, scaling it, and running the request harness. `make help` SHALL list the targets.

#### Scenario: Combined check
- **WHEN** a developer runs `make check`
- **THEN** lint, typecheck and tests all run and the command fails if any fails

### Requirement: Containerised run with horizontal scaling
The project SHALL provide a compose setup that starts the service behind a single published load-balanced port, and SHALL support running multiple service replicas without host port conflicts.

#### Scenario: Scale to three replicas
- **WHEN** a developer runs `make scale N=3`
- **THEN** three service containers run and requests to the published port are distributed across them

### Requirement: Request harness
The project SHALL provide a harness that sends a named set of valid and invalid requests to a configurable base URL, compares each response status with the scenario's expectation, prints a per-scenario pass/fail summary, and exits non-zero if any scenario fails. Scenarios SHALL be defined as data so new ones can be added without changing the runner.

#### Scenario: Harness against healthy service
- **WHEN** the harness runs against a service implementing `log-ingestion`
- **THEN** every scenario passes and the harness exits zero

#### Scenario: Harness detects regression
- **WHEN** the service returns an unexpected status for a scenario
- **THEN** that scenario is reported as failed with expected and actual status, and the exit code is non-zero

#### Scenario: Run a single scenario
- **WHEN** the harness is given a scenario name
- **THEN** only that scenario runs

### Requirement: Harness web UI
The project SHALL provide a local web UI, started by a Makefile target, that lists every harness scenario with its method, path and expected status, and runs all scenarios or a single one against a base URL and API key entered on the page. It SHALL use the same scenarios, pacing and pass/fail rules as the CLI harness.

#### Scenario: Start the UI
- **WHEN** a developer runs `make harness-ui`
- **THEN** a page is served on `http://127.0.0.1:4000` (or `HARNESS_UI_PORT`) listing every scenario defined in the harness

#### Scenario: Run all scenarios
- **WHEN** the developer clicks "Run all" against a healthy service
- **THEN** every scenario shows as passed with its actual status, and a summary shows the passed and failed counts

#### Scenario: Run one scenario
- **WHEN** the developer clicks the run button on one scenario
- **THEN** only that scenario is sent and its result is shown

#### Scenario: Service unreachable
- **WHEN** a run targets a base URL where nothing is listening
- **THEN** each scenario shows as failed with no response and the connection error text

#### Scenario: Override base URL and API key
- **WHEN** the developer changes the base URL or API key on the page and runs
- **THEN** requests go to that base URL with that key

#### Scenario: See the request before sending it
- **WHEN** the developer expands a scenario on the page
- **THEN** the page shows the request that will be sent: method and full URL built from the base URL field, every header including `Authorization` with the key from the API key field when the scenario sends it, the body, and the number of concurrent sends for a burst
- **AND** the shown URL and `Authorization` header follow edits to the base URL and API key fields

#### Scenario: Simulate production traffic
- **WHEN** the developer clicks "Simulate traffic" with a rate in requests per second
- **THEN** the UI server keeps sending batches of random log records that the API accepts (varied services, levels, messages and metadata, current timestamps) at about that rate until stopped, so telemetry keeps flowing like a production service
- **AND** the page shows live counts of requests and records sent, responses by status, recent requests, and the last request as raw HTTP, and keeps doing so after a reload
- **AND** the traffic keeps flowing when the page is in a background tab or closed, and stops when the developer stops it or the UI server exits

#### Scenario: Manual run while simulating
- **WHEN** a manual scenario run is requested while traffic is being simulated, or traffic is started while a manual run is in flight
- **THEN** the server responds `409` and sends no requests

### Requirement: Harness UI is local only
The harness UI server SHALL listen on the loopback interface only and SHALL reject a run request that names an unknown scenario with a `400` response.

#### Scenario: Unknown scenario
- **WHEN** a run request names a scenario that does not exist
- **THEN** the server responds `400` with the list of known scenario names and sends no requests

#### Scenario: Loopback bind
- **WHEN** the UI server starts
- **THEN** it accepts connections on `127.0.0.1` and not on other interfaces

### Requirement: Worker and queue in the local stack
The compose setup SHALL start the queue backend and at least one worker alongside the API, and the Makefile SHALL provide a target to run the worker on the host. `make check` SHALL pass without a running queue backend.

#### Scenario: Stack up
- **WHEN** a developer runs `make up` and posts a valid batch
- **THEN** the worker's logs show each record after its delay

#### Scenario: Check without Redis
- **WHEN** a developer runs `make check` with no Redis available
- **THEN** it passes (queue-backed integration tests are skipped)

### Requirement: Integration tests against a throwaway Redis
The Makefile SHALL provide a `test-integration` target that starts a disposable Redis container on a port separate from `make redis`, runs the whole test suite with `REDIS_URL` pointing at it so that no queue-backed test is skipped, and removes the container afterwards whether the tests pass or fail. The target SHALL exit with the test suite's exit code. `make help` SHALL list it.

#### Scenario: Integration run
- **WHEN** a developer with Docker runs `make test-integration`
- **THEN** the queue, tracing, messaging and shared rate-limit integration tests run (none are skipped) and the command exits zero if they pass

#### Scenario: Failing test
- **WHEN** a test fails during `make test-integration`
- **THEN** the command exits non-zero and no Redis container from the run is left behind

#### Scenario: Dev Redis untouched
- **WHEN** `make redis` is already running on port 6379 and `make test-integration` runs
- **THEN** the run does not conflict with it or change its data

### Requirement: Pinned package manager
The project SHALL declare its pnpm major version in `package.json` (`packageManager`), matching the version used to build the image, so that Corepack picks the same pnpm on any machine.

#### Scenario: Newer global pnpm
- **WHEN** a developer with Corepack enabled and a newer global pnpm runs `make install`
- **THEN** pnpm 9 is used and the frozen lockfile installs without changes
