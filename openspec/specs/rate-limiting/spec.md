# rate-limiting Specification

## Purpose
TBD - created by archiving change add-auth-rate-limiting. Update Purpose after archive.

## Requirements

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

### Requirement: Harness covers auth and rate limiting
Harness scenarios SHALL support request headers and a repeat count. The harness SHALL send a key taken from `API_KEY` (default: the key in the committed config) and include scenarios for missing key, invalid key and a burst expecting `429`.

#### Scenario: Burst scenario
- **WHEN** a scenario sends more concurrent requests than the limit allows
- **THEN** it passes only if at least one response has the expected status

### Requirement: Shared limit across replicas
When `REDIS_URL` is configured, the per-key limit SHALL be enforced against a counter shared by all service replicas, so that N replicas together admit no more than `rateLimit.limit` requests per key per window regardless of which replica receives them. When `REDIS_URL` is not set, the service SHALL count in process memory.

#### Scenario: Scaled burst
- **WHEN** three replicas run with a shared Redis and one key sends a burst through nginx
- **THEN** at most `rateLimit.limit` requests in the window are accepted and the rest get `429`

#### Scenario: No Redis configured
- **WHEN** `REDIS_URL` is unset
- **THEN** the service starts and limits per key in memory

### Requirement: Redis failure handling
The service SHALL refuse to start if `REDIS_URL` is set but Redis cannot be reached at startup. If Redis fails while the service is running, the rate limiter SHALL let requests through (fail open) and log the error, so the response is decided by the rest of the request path.

#### Scenario: Unreachable at startup
- **WHEN** `REDIS_URL` points at an unreachable server
- **THEN** startup fails with a message naming the problem and the process exits non-zero

#### Scenario: Redis lost at runtime
- **WHEN** Redis becomes unavailable while the service is running
- **THEN** authenticated requests get neither `429` nor `500` from the limiter (the queue answers `503`) and a JSON error line is logged

#### Scenario: Store error with a working sink
- **WHEN** the limiter's store throws but the sink accepts the batch
- **THEN** the request gets `202`
