# Spec Delta

## ADDED Requirements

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
