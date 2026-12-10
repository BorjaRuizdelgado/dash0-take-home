## ADDED Requirements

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
