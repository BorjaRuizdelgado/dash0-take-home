# api-auth Specification

## Purpose
TBD - created by archiving change add-auth-rate-limiting. Update Purpose after archive.

## Requirements

### Requirement: Bearer API-key authentication
Requests to `/logs/*` SHALL carry `Authorization: Bearer <api-key>` where the key is one of the configured API keys. Requests with a missing header, a non-Bearer scheme, or an unknown key SHALL be rejected with `401` and a JSON `{error}` body, before the request body is parsed.

#### Scenario: Valid key
- **WHEN** a client posts a valid batch with a configured key
- **THEN** the response is `202`

#### Scenario: Missing header
- **WHEN** a request to `/logs/json` has no `Authorization` header
- **THEN** the response is `401` and nothing is emitted

#### Scenario: Unknown key
- **WHEN** the bearer token matches no configured key
- **THEN** the response is `401`

#### Scenario: Unknown route stays 404
- **WHEN** an unauthenticated request targets a route outside `/logs`
- **THEN** the response is `404`

### Requirement: Swappable key store
Key lookup SHALL go through a `KeyStore` interface that resolves a presented token to a key id (or nothing). The in-memory implementation SHALL hold only SHA-256 digests of keys and resolve a token in constant time with respect to the number of keys.

#### Scenario: Replace the store
- **WHEN** `createApp` is given a different `KeyStore` implementation
- **THEN** authentication uses it without changes to the middleware

### Requirement: Configured keys
API keys SHALL be read from the config file as `apiKeys: [{id, key}]`. The service SHALL refuse to start if the file is missing, invalid, or has no keys or duplicate ids.

#### Scenario: Invalid config
- **WHEN** the config file fails validation
- **THEN** startup fails with a message naming the problem
