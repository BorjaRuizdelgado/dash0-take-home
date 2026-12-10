## ADDED Requirements

### Requirement: Per-key rate limit
The service SHALL limit authenticated requests to `/logs/*` per API key to `rateLimit.limit` requests per `rateLimit.windowMs` (default 10 per 1000 ms). Requests over the limit SHALL be rejected with `429`, a JSON `{error}` body and a `Retry-After` header. Limits of different keys SHALL be independent. Rejected-auth requests SHALL NOT count against or create any limiter state.

#### Scenario: Burst over the limit
- **WHEN** one key sends more than the limit within a window
- **THEN** the excess requests get `429` with `Retry-After`

#### Scenario: Independent keys
- **WHEN** key A is rate limited
- **THEN** requests with key B are still accepted

#### Scenario: Window resets
- **WHEN** the window elapses after a `429`
- **THEN** the key can send requests again

#### Scenario: Unauthenticated flood
- **WHEN** requests with invalid keys exceed the limit
- **THEN** they all get `401`, never `429`

### Requirement: Configurable limit
`rateLimit.limit` and `rateLimit.windowMs` SHALL come from the config file and be validated as positive integers.

#### Scenario: Custom limit
- **WHEN** the config sets `limit: 2`
- **THEN** the third request in a window gets `429`

### Requirement: Exact limit across replicas
The compose load balancer SHALL route all requests carrying the same `Authorization` header to the same replica, so the in-memory limit holds when scaled.

#### Scenario: Scaled burst
- **WHEN** three replicas run and one key sends a burst through nginx
- **THEN** the burst is limited at the configured rate, not three times it

### Requirement: Harness covers auth and rate limiting
Harness scenarios SHALL support request headers and a repeat count. The harness SHALL send a key taken from `API_KEY` (default: the key in the committed config) and include scenarios for missing key, invalid key and a burst expecting `429`.

#### Scenario: Burst scenario
- **WHEN** a scenario repeats a request more than the limit allows
- **THEN** it passes only if the final response has the expected status
