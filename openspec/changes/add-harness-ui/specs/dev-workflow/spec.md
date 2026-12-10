# Spec Delta

## ADDED Requirements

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

#### Scenario: Keep sending
- **WHEN** the developer turns on "Keep sending" with an interval
- **THEN** the UI server runs every scenario, waits the interval, and repeats until stopped, so telemetry keeps flowing without manual clicks
- **AND** the page shows that the loop is running, how many runs it has done, and the latest results, and keeps doing so after a reload
- **AND** the loop keeps running when the page is in a background tab or closed, and stops when the developer turns it off or the UI server exits

#### Scenario: Manual run while sending
- **WHEN** a manual run is requested while the loop is running
- **THEN** the server responds `409` and sends no requests

### Requirement: Harness UI is local only
The harness UI server SHALL listen on the loopback interface only and SHALL reject a run request that names an unknown scenario with a `400` response.

#### Scenario: Unknown scenario
- **WHEN** a run request names a scenario that does not exist
- **THEN** the server responds `400` with the list of known scenario names and sends no requests

#### Scenario: Loopback bind
- **WHEN** the UI server starts
- **THEN** it accepts connections on `127.0.0.1` and not on other interfaces
