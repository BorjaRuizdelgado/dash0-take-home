# Log ingestion service

HTTP service that ingests batches of structured logs. The exercise statement is in [docs/statement.md](docs/statement.md); known issues are in [docs/known-issues.md](docs/known-issues.md), and tracing and telemetry configuration is in [docs/observability.md](docs/observability.md).

## Quick start

All day-to-day work goes through the Makefile. Run `make help` to list the targets.

```sh
make install      # install dependencies (frozen lockfile)
make check        # lint + typecheck + tests
make test-integration # tests against a throwaway Redis in Docker on localhost:6390 (no skipped files)
make dev          # run on the host in watch mode (http://localhost:3003)
make up           # build and start api, worker, redis, otel-collector + nginx (telemetry in docs/observability.md)
make scale N=3    # run three api replicas behind nginx and three workers (W=<n> sets workers)
make logs         # follow container logs (Ctrl-C to stop)
make harness      # send the request scenarios to http://localhost:8080
make harness-ui   # request harness page on http://127.0.0.1:4000
make down         # stop and remove the compose stack
make otel-validate # validate the OpenTelemetry Collector configs (needs docker)
```

## Observability

Traces follow each request from the API through the Redis queue to the worker, and metrics cover the API, the queue and the worker, plus Redis and per-container stats. Log lines carry the trace and span ids, so a log can be matched to its trace. All telemetry goes to the `otel-collector` service. By default it only prints to its log (`collector/local.yaml`, nothing leaves Docker). To send to Dash0, copy `.env.example` to `.env` (untracked), fill in your endpoint and token, and keep `OTEL_COLLECTOR_CONFIG=dash0.yaml`. Details and the metric list are in [docs/observability.md](docs/observability.md).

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

The service runs as a multi-stage image (`Dockerfile`: build with `tsc`, then a runtime image with production dependencies running `node dist/api/index.js` as a non-root user). `docker-compose.yml` starts the `api` service with no host port, and an `nginx` load balancer published on `localhost:8080`. nginx resolves `api` through Docker's DNS on each request, so replicas added with `--scale` are picked up without a reload.

```sh
make up          # build the image and start api, worker, redis, otel-collector and nginx on http://localhost:8080
make scale N=3   # three api replicas behind nginx and three workers (W=<n> sets the worker count)
make logs        # follow the accepted-record lines from every replica
make down        # stop and remove the stack
```

Send a batch through the load balancer:

```sh
curl -X POST http://localhost:8080/logs/json \
  -H 'Authorization: Bearer dev-key-change-me' \
  -H 'content-type: application/json' \
  -d '[{"timestamp":"2024-11-01T12:00:00Z","level":"info","message":"hello"}]'
```

## Authentication and rate limiting

`/logs/*` requires `Authorization: Bearer <api-key>`; a missing, malformed or unknown key gets `401` before the body is parsed. Each key is limited to 10 requests per second (fixed window); excess requests get `429` with a `Retry-After` header. Unauthenticated requests never count against a limit. With `REDIS_URL` set (queue mode, as in `make up` and `make scale`), counters are shared through Redis, so all replicas together admit one limit per key. Without it, counters are in memory per process. The fixed window allows up to 2x the limit across a window edge.

Keys and the limit live in `config/service.json` (override the path with `CONFIG_FILE`; the service refuses to start if it is invalid):

```json
{ "rateLimit": { "limit": 10, "windowMs": 1000 }, "apiKeys": [{ "id": "demo", "key": "dev-key-change-me" }] }
```

The committed `dev-key-change-me` is a development key so `make up` and `make harness` work with no setup; mount your own file in real deployments. Keys are looked up through the `KeyStore` interface (`src/api/auth/keyStore.ts`), so the in-memory store can be swapped.

## Request harness

`harness/` sends a named set of valid and invalid requests to the service and checks each response status against the scenario's expectation. It prints one PASS/FAIL line per scenario and exits non-zero if any scenario fails.

```sh
make harness                                  # all scenarios against http://localhost:8080 (after make up)
make harness SCENARIO="empty array"           # one scenario by name
BASE_URL=http://localhost:3003 make harness   # any other base URL (e.g. make dev)
API_KEY=my-key make harness                   # key to send (default: the dev key)
```

Scenarios are data in `harness/scenarios.ts`. To add one, append an entry to the `scenarios` array:

```ts
jsonPost('batch of two', [record(), record({ level: 'error' })], 202),
```

Each entry has a unique `name`, a `request` (`method`, `path`, optional `headers`, and a raw `body` string) and an `expectStatus`. Use `JSON.stringify` for JSON bodies, or pass a raw string to send malformed JSON. The runner in `harness/run.ts` does not change when scenarios are added. `harness/integration.test.ts` runs every scenario against `createApp()` on an ephemeral port, so `make check` covers new scenarios too.

Requests are authenticated with `API_KEY` unless a scenario sets `auth: false` or its own `Authorization` header. A request can set `repeat: N` to send N requests concurrently; the scenario passes if any response has the expected status. The burst scenario uses this to expect `429`. The sends are concurrent so that a slow request cannot spread the burst across two rate-limit windows. The runner pauses briefly between scenarios, and waits out the rate-limit window before a burst, so earlier scenarios are not throttled.

### Harness UI

`make harness-ui` (or `pnpm harness:ui`) serves a page on http://127.0.0.1:4000 that lists every scenario. "Run all" runs the whole set, and each row has its own Run button. Each result shows pass or fail, the expected and actual status, and the error (for example `fetch failed (ECONNREFUSED)` when nothing is listening). A summary above the table shows the passed and failed counts and the duration. The port is set with `HARNESS_UI_PORT` (default 4000). `BASE_URL` and `API_KEY` prefill the page's fields (defaults `http://localhost:8080` and the dev key); both can be edited on the page for each run. Each row can be expanded (or use "Expand all") to show its request as raw HTTP: method and full URL, headers including `Authorization` from the API key field, and the body. JSON bodies are pretty-printed, and bodies over 2 KB are cut. The view follows edits to the base URL and API key.

It uses the same scenarios, pacing and pass/fail rules as `make harness`. A full run takes a few seconds, and the page shows results when it finishes (no streaming).

"Simulate traffic" sends a steady stream of random, valid log batches to `/logs/json` so Dash0 shows production-like telemetry. Each batch has 1-20 records from six made-up services such as checkout, payments and auth, mostly `info` with some `warn`, `error` and `debug`, realistic `meta`, and about 1% marked `simulateFailure` so worker retries show up. "Requests/s" sets the rate (default 2, range 0.2-5, under the API's 10 requests per second per key), and the panel shows requests, records, actual rate, responses by status, the level mix, recent requests and the last request sent. The traffic runs in the UI server, not the tab, so it carries on in a background tab or with the page closed and a reload shows it; Stop ends it after the in-flight request, and stopping `make harness-ui` also stops it. While it is on, manual scenario runs are refused with 409.

Local only: the server binds to 127.0.0.1, has no auth, and sends requests to whatever base URL is typed in. It is a dev tool and is not part of the Docker compose stack.

## Queue and worker

- The API validates each batch, enqueues one BullMQ job per record on Redis, and answers `202` only after the enqueue succeeds. If Redis fails while the API is running, it answers `503`.
- A Redis that is connected but does not answer also gives `503`, within about 2–4 s. Each Redis command in the API times out after 2 s. The rate-limit check then fails open, and the depth check (or the enqueue) answers `503` with `{"error":"Queue unavailable"}`. Without the timeout, the request would hang until nginx returns `504`.
- A separate worker service pulls jobs, waits a random 1–5 s, and prints each record as a JSON line to STDOUT.
- If the enqueue fails part-way, some records may already be queued behind the `503`, and a retried batch is processed twice (see [known issues](docs/known-issues.md)).
- Both scale horizontally: `make scale N=3 W=2` runs three API replicas and two workers (`W` defaults to `N`).

| Variable | Service | Default | Purpose |
| --- | --- | --- | --- |
| `REDIS_URL` | API | unset | Set it to enable queue mode and the rate limit shared across replicas. The API refuses to start if Redis is unreachable at startup. Unset, the API prints records to STDOUT and counts rate limits in memory. |
| `MAX_QUEUE_DEPTH` | API | `10000` | Queue mode only. When the waiting depth is at or above this value, the API answers `503` with a `Retry-After` header instead of enqueueing. `0` disables the limit. |
| `REDIS_URL` | worker | none | Required. The worker refuses to start without it. |
| `WORKER_CONCURRENCY` | worker | `5` | Jobs processed in parallel per worker process. |
| `WORKER_FAILURE_RATE` | worker | `0` | Share of attempts (0–1) that fail on purpose, to exercise retries. |

Integers are validated at startup: `PORT` (1–65535, default `3003`), `BODY_LIMIT_BYTES` (at least 1, default `1048576`), `MAX_BATCH_SIZE` (at least 1, default `1000`), `MAX_QUEUE_DEPTH` (at least 0) and `WORKER_CONCURRENCY` (at least 1, default `5`). An unset or empty variable uses its default. Any other value, such as `abc`, `10kb`, `-1` or `1.5`, stops the process with exit code 1 and a JSON error line that names the variable and the rejected value (for example `MAX_BATCH_SIZE must be an integer of at least 1, got "abc"`).

Behaviour:

- Backpressure (queue mode): when the waiting depth is at or above `MAX_QUEUE_DEPTH`, the API answers `503` with `{"error":"Queue full"}` and `Retry-After: 5`, and enqueues nothing. Validation runs first, so an invalid batch still gets `400`. The depth is the waiting count only, and the check is not atomic across replicas, so the limit can be overshot slightly (see [known issues](docs/known-issues.md)).
- Up to 3 retries per record (4 attempts in total), with a fixed 1 s backoff between attempts.
- Failed jobs are kept (last 1000) in BullMQ's failed set.
- To see failures and retries, send a record with `"meta": {"simulateFailure": true}` (it fails every attempt) or set `WORKER_FAILURE_RATE` (see [docs/observability.md](docs/observability.md#triggering-failures)).
- Concurrency is 5 per worker by default.
- The worker shuts down gracefully on `SIGTERM`.
- A killed worker's in-flight jobs are picked up again after BullMQ's stalled-job check (about 30 s).

To see it working:

```sh
make up                      # api, nginx, redis and worker in Docker
make harness                 # post a batch of scenarios
docker compose logs -f worker
```

On the host:

```sh
make redis                               # throwaway Redis on localhost:6379
REDIS_URL=redis://localhost:6379 make dev  # API enqueues instead of printing
make worker                              # worker on the host
```

The Redis integration tests (`*.integration.test.ts`) run only when `REDIS_URL` is set and are skipped otherwise, so `make test` and `make check` skip them. `make test-integration` starts its own Redis container (`log-service-redis-test` on localhost:6390, separate from `make redis`), runs the whole suite against it, and removes the container when it exits.
