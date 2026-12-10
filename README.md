# Log ingestion service

HTTP service that ingests batches of structured logs. The exercise statement is in [docs/statement.md](docs/statement.md); known issues are in [docs/known-issues.md](docs/known-issues.md).

## Quick start

All day-to-day work goes through the Makefile. Run `make help` to list the targets.

```sh
make install      # install dependencies (frozen lockfile)
make check        # lint + typecheck + tests
make dev          # run on the host in watch mode (http://localhost:3003)
make up           # build and start api + nginx in Docker (http://localhost:8080)
make scale N=3    # run three api replicas behind nginx
make logs         # follow container logs (Ctrl-C to stop)
make harness      # send the request scenarios to http://localhost:8080
make down         # stop and remove the compose stack
```

## Code quality

ESLint (flat config in `eslint.config.mjs`) enforces the TypeScript recommended rules plus these limits:

| Rule | Limit |
| --- | --- |
| `complexity` | 10 |
| `max-lines` | 150 per file (blank lines and comments skipped) |
| `max-lines-per-function` | 40 (100 in `*.test.ts`) |
| `max-depth` | 3 |
| `max-params` | 4 |
| `no-console` | error (write output via `process.stdout.write` or the sink) |

Commands:

```sh
make lint       # ESLint over the whole project
make typecheck  # tsc --noEmit
make test       # vitest run
```

## Docker and compose

The service runs as a multi-stage image (`Dockerfile`: build with `tsc`, then a runtime image with production dependencies running `node dist/index.js` as a non-root user). `docker-compose.yml` starts the `api` service with no host port, and an `nginx` load balancer published on `localhost:8080`. nginx resolves `api` through Docker's DNS on each request, so replicas added with `--scale` are picked up without a reload.

```sh
make up          # build the image and start api + nginx on http://localhost:8080
make scale N=3   # run three api replicas behind nginx
make logs        # follow the accepted-record lines from every replica
make down        # stop and remove the stack
```

Send a batch through the load balancer:

```sh
curl -X POST http://localhost:8080/logs/json \
  -H 'content-type: application/json' \
  -d '[{"timestamp":"2024-11-01T12:00:00Z","level":"info","message":"hello"}]'
```

## Request harness

`harness/` sends a named set of valid and invalid requests to the service and checks each response status against the scenario's expectation. It prints one PASS/FAIL line per scenario and exits non-zero if any scenario fails.

```sh
make harness                                  # all scenarios against http://localhost:8080 (after make up)
make harness SCENARIO="empty array"           # one scenario by name
BASE_URL=http://localhost:3003 make harness   # any other base URL (e.g. make dev)
```

Scenarios are data in `harness/scenarios.ts`. To add one, append an entry to the `scenarios` array:

```ts
jsonPost('batch of two', [record(), record({ level: 'error' })], 202),
```

Each entry has a unique `name`, a `request` (`method`, `path`, optional `headers`, and a raw `body` string) and an `expectStatus`. Use `JSON.stringify` for JSON bodies, or pass a raw string to send malformed JSON. The runner in `harness/run.ts` does not change when scenarios are added. `harness/integration.test.ts` runs every scenario against `createApp()` on an ephemeral port, so `make check` covers new scenarios too.

Planned scenarios from later changes (missing or invalid API key expecting `401`, and a rate-limit burst expecting `429`) will use the same format. Bursts will need an optional repeat count on the request, which the runner does not support yet.
