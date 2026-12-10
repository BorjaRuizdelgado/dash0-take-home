# Tasks

Each group is one PR, in order.

## 1. PR1: SDK bootstrap + traces through the queue

- [ ] 1.1 Add OTel deps and `bullmq-otel`; verify `pnpm install --frozen-lockfile` and `make typecheck` pass and bullmq 6 is compatible
- [ ] 1.2 Add `src/shared/telemetry.ts` (NodeSDK, env-only config, disabled when no endpoint/`OTEL_SDK_DISABLED`); import first in api and worker; unit test that disabled mode is a no-op
- [ ] 1.3 Wire `BullMQOtel` into Queue and Worker; test (in-memory exporter) that API span, enqueue span and worker span share one trace id, and that an incoming `traceparent` is continued
- [ ] 1.4 Add a per-entry worker span (child of the enqueue context) with `log.level`, `log.service`, `queue.depth`, `worker.retry_count`; on failure set error status and `recordException`; processor tests assert attributes, missing `meta.service`, retry count on attempt 2, and exception event on failure
- [ ] 1.5 Add `OTEL_*` vars to compose with distinct service names; document in `docs/observability.md`; verify `make check` passes

## 2. PR2: Collector and Dash0 export

- [ ] 2.1 Add `otel-collector` service + `otel-collector.yaml` (OTLP in, batch, OTLP out to Dash0; `debug` exporter when no token); verify config with a `make otel-validate` target
- [ ] 2.2 Add `.env.example`, load `.env` in compose, keep `.env` gitignored; verify `git ls-files` has no token and `make up` works without `.env`
- [ ] 2.3 Manual verification: `make up`, send a batch with `make harness`, see the trace in Dash0 and record a short note/screenshot reference in docs
- [ ] 2.4 Document setup (token, endpoint, rotate the pasted key) in `docs/observability.md`

## 3. PR3: Metrics and log correlation

- [ ] 3.1 Add `src/shared/metrics.ts` with accepted-records counter, queue-depth gauge, job-duration histogram, failed-jobs counter; unit tests with an in-memory metric reader
- [ ] 3.2 Add `trace_id`/`span_id` to JSON log helpers; test that a log inside an active span carries them and one outside does not
- [ ] 3.3 Verify metrics arrive in Dash0 under `make scale N=3 W=2` and update docs

## 4. PR4: Infra telemetry and wrap-up

- [ ] 4.1 Add `docker_stats` and `redis` receivers to the collector (socket mounted read-only); verify container and Redis metrics in Dash0
- [ ] 4.2 Add "Kubernetes/Istio follow-up" note (Dash0 operator for pod status) to `docs/observability.md` and update `docs/known-issues.md` (remove "No tracing or metrics yet")
- [ ] 4.3 Update README and Makefile help (`make help` lists new targets); verify `make check` and the harness still pass
