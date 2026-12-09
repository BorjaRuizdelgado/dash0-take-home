# Tasks

Each numbered group is one PR, merged in order. Every PR must leave `pnpm test` (and, from PR 1 onward, lint and typecheck) green.

## 1. PR 1 – Linter and quality gate

- [x] 1.1 Add `eslint`, `typescript-eslint` dev deps and `eslint.config.mjs` with recommended rules plus complexity 10, max-lines 150, max-lines-per-function 40, max-depth 3, max-params 4, no-console; verify `pnpm lint` passes on the current tree
- [x] 1.2 Add `lint` and `typecheck` scripts to `package.json`; verify `pnpm typecheck` passes
- [x] 1.3 Replace the `console.log` in `src/index.ts` with `process.stdout.write` (or a minimal startup log helper) so no-console passes; verify lint is clean
- [x] 1.4 Verify the gate bites: temporarily add a function with 11 branches and confirm lint fails naming `complexity`, then revert
- [x] 1.5 Add a short "Code quality" section to README listing the limits and commands

## 2. PR 2 – `POST /logs/json`

- [ ] 2.1 Add `zod`, `supertest`, `@types/supertest`; define `LogRecord` schema and batch schema (1..max, strict) in `src/logs/schema.ts` with unit tests for each valid/invalid shape in the spec
- [ ] 2.2 Add `LogSink` interface and `stdoutSink` in `src/logs/sink.ts`; unit test that it writes one JSON line per record
- [ ] 2.3 Add `src/logs/router.ts` (validate whole batch, push to sink, `202 {accepted}`, `400 {error, details:[{index,message}]}`); route tests with a fake sink cover: valid batch, single record, no meta, one bad record (nothing emitted, index reported), non-array, empty array, oversize batch
- [ ] 2.4 Add `src/http/errors.ts` (JSON 404, malformed-JSON 400, 413 handler) and wire in `createApp(sink)`; tests cover unknown route, bad JSON, oversized body
- [ ] 2.5 Add `bodyLimit` and `maxBatchSize` to `src/config.ts`; wire in `src/index.ts` with `stdoutSink`; remove the Hello World route and its usage
- [ ] 2.6 Verify end to end: `pnpm dev` then `curl` a valid and an invalid batch, confirming `202` and STDOUT lines / `400`

## 3. PR 3 – Docker and compose

- [ ] 3.1 Add multi-stage `Dockerfile` and `.dockerignore`; verify `docker build` succeeds and the container serves a valid `POST /logs/json`
- [ ] 3.2 Add `nginx.conf` and `docker-compose.yml` (`api` without host port, `nginx` on 8080 with Docker DNS resolver); verify `docker compose up --build` serves requests on `localhost:8080`
- [ ] 3.3 Verify scaling: `docker compose up --scale api=3`, send ≥10 requests, confirm all three containers' logs show records
- [ ] 3.4 Document compose usage in README

## 4. PR 4 – Makefile

- [ ] 4.1 Add `Makefile` with `help` (default), `install`, `dev`, `start`, `lint`, `typecheck`, `test`, `check`, `up`, `down`, `scale N=`, `logs`; verify each target runs and `make help` lists them
- [ ] 4.2 Verify `make check` fails when a lint error is introduced and passes after revert
- [ ] 4.3 Update README quick-start to use make targets only

## 5. PR 5 – Request harness

- [ ] 5.1 Add `harness/scenarios.ts` (data) with good scenarios (single, batch of N, no meta) and bad ones (bad JSON, non-array, empty array, bad level, bad timestamp, missing message, extra field, one bad record in a batch, oversize body, unknown route), each with expected status
- [ ] 5.2 Add `harness/run.ts` runner (`BASE_URL`, optional scenario name arg, per-scenario pass/fail output, non-zero exit on failure) and unit tests for the compare/summary logic
- [ ] 5.3 Add an integration test that starts `createApp()` on an ephemeral port and runs all scenarios against it; verify it passes and that a deliberately wrong expectation fails
- [ ] 5.4 Add `make harness` (and `make harness SCENARIO=<name>`); verify against `make up`
- [ ] 5.5 Document how to add scenarios (including the planned auth/rate-limit ones) in README

## Workflow follow-up

- Archive the change after all five PRs are merged.
