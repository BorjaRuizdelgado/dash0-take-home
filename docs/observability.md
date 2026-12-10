# Observability

The API and the worker emit OpenTelemetry traces. A single trace follows a request from the API through the BullMQ job to the worker.

## What is emitted

- **Trace across API, queue and worker.** `bullmq-otel` propagates the trace context inside the job, so the worker's spans join the API request's trace.
- **Messaging attributes on BullMQ spans.** The PRODUCER (`addBulk`) and CONSUMER (`process`) spans also carry the OpenTelemetry messaging conventions: `messaging.system` (`bullmq`), `messaging.destination.name` (the queue), `messaging.operation.type` (`send` or `process`), `messaging.operation.name`, and `messaging.batch.message_count` for bulk adds. This lets backends draw the queue as a messaging hop instead of a direct API-to-worker call.
- **HTTP and Express spans** in both services, from the targeted OpenTelemetry instrumentations (not the full auto-instrumentation bundle).
- **ioredis spans come from the worker only.** The API does not record them: BullMQ's `addBulk` sends one `EVALSHA` per record through a pipeline, so a batch of N records would add about N spans to the request's trace (52 for a 50-record batch, counting the rate-limit and depth checks) and flood the span buffer. The enqueue still shows as the single `addBulk` producer span. The API's Redis latency is still visible as time inside its HTTP span, and Redis server metrics come from the collector's `redis` receiver.
- **`log.process` span** per record in the worker, with attributes:
  - `log.level` (always set)
  - `log.service` (`meta.service`, or `unknown` when the record has none)
  - `queue.depth` (waiting jobs at processing time; omitted if the lookup fails)
  - `worker.retry_count` (the job's attempt number, starting at 0)
  - `worker.concurrency` (the worker's configured limit, `WORKER_CONCURRENCY`)
  - `worker.in_flight` (jobs running in this worker process when this one started, itself included; at most `worker.concurrency`)
- **Failures** are recorded on the `log.process` span as an exception event and an error status, then the job is retried or failed as before.
- **HTTP routes on rejections.** Auth (`401`) and rate-limit (`429`) rejections happen in middleware mounted on `/logs`, before the `/json` handler, so their HTTP spans carry the route `/logs`, not `/logs/json`. Count rejections by status code, not by route.

## Triggering failures

No job fails in normal traffic, so retries and error spans need a trigger:

- **Per record:** `"meta": { "simulateFailure": true }` makes every attempt for that record fail with `SimulatedFailureError`. The record is retried and ends in BullMQ's failed set after 4 attempts (1 try plus 3 retries, so `worker.retry_count` reaches 3). `make harness` sends one such record (scenario `simulated failure`).
- **Random share:** `WORKER_FAILURE_RATE` (0 to 1, default `0`) fails that share of attempts, so most records still succeed on a retry. For example `WORKER_FAILURE_RATE=0.3 make up`. The worker refuses to start if the value is not a number in that range.

A simulated failure happens after the processing delay and before the record is written, so a failed attempt prints nothing to STDOUT.

## Metrics

Custom instruments are defined in `src/shared/metrics.ts`, under the meter `log-ingestion-service`.

| Name | Type | Unit | Recorded in | Attributes | Meaning |
|---|---|---|---|---|---|
| `records.accepted` | counter | `{record}` | API, after the sink accepts a batch (adds the batch size) | none | Records accepted and handed to the sink |
| `queue.depth` | observable gauge | `{job}` | API, each replica | none | Jobs waiting in the log queue |
| `job.duration` | histogram | `s` | worker, per attempt | `log.level` | Wall time to process one job |
| `jobs.failed` | counter | `{job}` | worker, per failed attempt | `log.level` | Job attempts that failed |
| `records.failed` | counter | `{record}` | worker, per record whose last allowed attempt fails | `log.level` | Log records that failed their last allowed attempt (retries exhausted) |
| `jobs.processed` | counter | `{job}` | worker, per successful attempt | `log.level` | Job attempts that completed |
| `jobs.in_flight` | up-down counter | `{job}` | worker | none | Jobs currently being processed (sum across workers) |

Notes:

- Each API replica reports the global waiting count for `queue.depth`, not its own share. Aggregate it with `max`, not `sum`, or the depth is multiplied by the replica count.
- `jobs.*` count attempts and `records.*` count entries. A record that fails all 4 attempts adds 4 to `jobs.failed` and 1 to `records.failed`, so report "entries failed" from `records.failed`.
- HTTP server metrics and spans come from the targeted instrumentations, not from this code. ioredis spans come from the worker's instrumentation list only (see "Where the code lives").
- Metrics are exported every 60 seconds by default. `OTEL_METRIC_EXPORT_INTERVAL` (milliseconds) overrides the interval.

## Log correlation

- Application logs written through `src/shared/log.ts` carry `trace_id` and `span_id` when they are written inside an active span.
- The API logs 5xx responses as `Request failed` with `status` and `error` to stderr (`src/api/http/errors.ts`).
- The processed record output of the worker and the stdout sink are product output. They are not modified by this instrumentation.

## Configuration

Configuration uses only the standard `OTEL_*` environment variables. The service adds no settings of its own.

- Telemetry is **off** unless an OTLP endpoint is set: any of `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` must be non-empty. Outside compose (`make dev`, `make worker`) nothing is set, so telemetry stays off unless you export one.
- In compose, `api` and `worker` send OTLP gRPC to `otel-collector:4317` on the compose network by default. `OTEL_EXPORTER_OTLP_ENDPOINT` overrides that target, and `OTEL_SDK_DISABLED=true` turns telemetry off.
- The collector reads `OTEL_COLLECTOR_CONFIG` from the environment and loads `collector/<name>` (default `local.yaml`). `local.yaml` receives OTLP and only prints telemetry (debug exporter); nothing leaves the compose network.
- Service names are `log-api` (API) and `log-worker` (worker), set in `docker-compose.yml` through `OTEL_SERVICE_NAME`.
- `OTEL_RESOURCE_ATTRIBUTES` carries `deployment.environment.name`, taken from `DEPLOY_ENV` (default `local`).
- Telemetry failures are logged to stderr and never stop the service: startup and shutdown errors are swallowed, and a failed queue-depth lookup only drops `queue.depth`.

## Exporting to Dash0

The collector in `collector/dash0.yaml` keeps the local debug output and also exports traces and metrics to Dash0 over OTLP gRPC.

1. Copy the template and create your local env file:

   ```sh
   cp .env.example .env
   ```

2. In `.env`, set `DASH0_AUTH_TOKEN` to your token and `DASH0_ENDPOINT` to the OTLP gRPC endpoint of your region, copied from Dash0 under **Settings > Endpoints**. Keep `OTEL_COLLECTOR_CONFIG=dash0.yaml`.
3. Start the stack: `make up`.
4. Generate traffic: `make harness`.
5. In Dash0, find traces by service name: `log-api` and `log-worker`.

Notes:

- `.env` is gitignored (`.env.*` too, except `.env.example`). Never commit it or paste the token into code, commits, tickets or chat.
- Only the collector container reads `DASH0_AUTH_TOKEN` (it is passed to that service in `docker-compose.yml`). The `api` and `worker` containers never see the token.
- If a token has ever been shared in chat, a ticket or a commit, rotate it in Dash0 under **Settings > Auth Tokens** and update `.env`.
- To check collector output locally, or to see why an export fails, run `docker compose logs -f otel-collector`.
- After changing either collector config, run `make otel-validate`. It validates both `collector/local.yaml` and `collector/dash0.yaml` with the pinned collector image, using dummy values, so it does not need your token.

## Verifying locally

1. Scale the API to 3 replicas and the worker to 2: `make scale N=3 W=2`.
2. Generate traffic: `make harness`.
3. Watch the collector: `docker compose logs -f otel-collector`. It shows traces and metrics batches, because every collector config (`local.yaml` and `dash0.yaml`) includes the debug exporter.

## Where the code lives

- `src/shared/telemetry.ts`: `startTelemetry()` and `shutdownTelemetry()`, which create the NodeSDK when enabled.
- `src/api/instrument.ts` and `src/worker/instrument.ts`: start the SDK on import, with `redisSpans: false` (API) and `redisSpans: true` (worker). Each must stay the **first import** in its entrypoint (`src/api/index.ts` and `src/worker/index.ts`), because the instrumentations patch express, http and (in the worker) ioredis only when they load. Do not reorder imports.
- `src/shared/queue.ts`: `createQueueTelemetry()`, passed as `telemetry` to every `Queue` and `Worker`.
- `src/worker/processor.ts`: the `log.process` span.

## Tests

```sh
pnpm test                                        # unit tests; Redis-gated tests are skipped
REDIS_URL=redis://localhost:6379 pnpm test       # also runs the queue and tracing integration tests
```

The Redis-gated tests need a Redis instance, for example `make redis`.

## Infrastructure metrics

Both collector configs (`collector/local.yaml` and `collector/dash0.yaml`) add two receivers to the metrics pipeline. Each polls every 30 seconds.

- **`docker_stats`** reads the Docker API through `/var/run/docker.sock` and reports CPU, memory, network and block I/O per container. On docker compose this is the stand-in for pod status.
- **`redis`** polls the `redis` service on the compose network and reports clients, memory, commands and keyspace.

Docker socket access (dev/demo only):

- The socket is mounted read-only in the `otel-collector` service. `:ro` does not limit API calls: anyone who can reach the Docker API controls the host. Do not mount the socket in production. Drop the `docker_stats` receiver and its volume instead.
- The collector image runs as UID 10001, which cannot open the socket. `group_add` adds the socket's group through `DOCKER_GID`, so the collector does not run as root. The default `0` works on Docker Desktop (macOS). On Linux, set `DOCKER_GID` to the host's docker group: `stat -c %g /var/run/docker.sock`.

## Kubernetes and Istio (follow-up)

Pod status and Istio mesh telemetry exist only on Kubernetes. This stack runs on docker compose, so there are no pods and no Istio sidecars, and nothing here reports them. The follow-up is:

- Install the Dash0 operator in the cluster. It collects pod and cluster metrics and can instrument workloads.
- Enable Istio's OTLP telemetry (tracing provider) and point it at the collector.

None of this is implemented in this repository.

## Verification in Dash0

Checked on 2026-12-10 with `make scale N=3 W=2` and `make harness`, exporting through `collector/dash0.yaml`:

- **Services:** `log-api`, `log-worker` and `redis` (inferred dependency) appear in the service catalog.
- **Traces:** a single trace starts at `POST /logs/json` (`log-api`) and contains the Express middleware spans, the BullMQ `addBulk` producer span, and the worker's `process` and `log.process` spans (`log-worker`). `log.process` carries `log.level`, `queue.depth` and `worker.retry_count`; `log.service` was absent for records without `meta.service` (it now defaults to `unknown`, and `worker.concurrency` and `worker.in_flight` were added after this check).
- **App metrics:** `records.accepted` and `queue.depth` (one series per API replica), `job.duration` (per worker and `log.level`), and `http.server.request.duration`. `jobs.failed` only appears after a job fails (use the `simulated failure` harness scenario or `WORKER_FAILURE_RATE`).
- **Infra metrics:** `container.*` from `docker_stats` and `redis.*` from the Redis receiver.

Failure simulation, checked on 2026-12-10 with `WORKER_FAILURE_RATE=0.3 make up`, `make harness` and one extra batch of 30 records:

- **Spans:** 111 `log.process` spans in Dash0, 74 `UNSET` and 37 `ERROR`, each error with an exception event. 3 errors came from `meta.simulateFailure` and 34 from the failure rate. Spans with `worker.retry_count` 1 and 2 are present.
- **Forced failure:** the `simulated failure` record (`log.service=harness`) has three `ERROR` spans in one trace, with `worker.retry_count` 0, 1 and 2, and ends in BullMQ's failed set. This run used 3 attempts. Re-checked after the switch to 4: one forced-failure record produced four `ERROR` spans in one trace, with `worker.retry_count` 0 to 3.
- **Attributes:** records without `meta.service` show `log.service=unknown`; `worker.concurrency=5` and `worker.in_flight` reaches 5.
- **Metrics:** `records.accepted` 78, `jobs.processed` 74, `jobs.failed` 37 and `jobs.in_flight` 0 once the queue drained. 74 + 4 jobs left in the failed set = 78.
