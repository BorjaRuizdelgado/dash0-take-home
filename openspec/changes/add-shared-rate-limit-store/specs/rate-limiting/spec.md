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
The service SHALL refuse to start if `REDIS_URL` is set but Redis cannot be reached at startup. If Redis fails while the service is running, requests SHALL be allowed (fail open) and the error SHALL be logged.

#### Scenario: Unreachable at startup
- **WHEN** `REDIS_URL` points at an unreachable server
- **THEN** startup fails with a message naming the problem

#### Scenario: Redis lost at runtime
- **WHEN** Redis becomes unavailable while the service is running
- **THEN** authenticated requests still get `202` and an error is logged
