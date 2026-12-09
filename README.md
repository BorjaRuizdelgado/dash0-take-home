# Node.js - take home assignment

## Background
You're building a core piece of an observability platform: a **log ingestion service**. 
Clients (agents running on customer infrastructure) ship batches of structured log entries to your service over HTTP. 
Your service must authenticate those clients, buffer incoming logs asynchronously, and process them reliably — 
all while being designed with scale in mind.

## Requirements

### Auth & Security

* Clients authenticate using an API key passed as a Bearer token.
  * API keys can be stored in memory for this exercise, but design your code to allow swapping in a persistent store later.
* Implement a simple rate limiter per API key (e.g. max 10 requests/second). 
  * An in-memory implementation is fine

### Log Ingestion Endpoint

* `POST /logs/json` - Accepts a batch of log entries as a JSON array of objects and each object is a log record.
* Validate the payload
* Push them onto an internal queue

#### Example payload
```json
[
    {
      "timestamp": "2024-11-01T12:00:00Z",
      "level": "error",
      "message": "Disk usage above 90%",
      "meta": { "host": "prod-server-1", "service": "disk-monitor" }
    }
]
```

### Log Processing
* A background worker drains the queue and "processes" each log entry
  * They should be logged to STDOUT
  * Simulate a processing delay per log entry to mimic real-world conditions
* The worker should process entries concurrently, but with a configurable concurrency limit (e.g. max 5 at a time).
* If a log entry fails processing, it should be retried up to 3 times

### Observability
* Instrument the service using the OpenTelemetry Node.js SDK (@opentelemetry/sdk-node)
* Create a child span for each log entry when it is picked up and processed by the worker.
* Add relevant span attributes: log.level, log.service (from meta.service), queue.depth, worker.retry_count.
* Mark spans as error when processing fails, and record the exception.
* Use Dash0 as Backend for OpenTelemetry traces. You can sign up for a free account at https://dash0.com and get your API key to configure the OpenTelemetry exporter.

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
