# Design

## Context

The harness is `harness/run.ts` (runner, pure helpers, CLI `main`) plus `harness/scenarios.ts` (data). `runScenarios` already paces scenarios and waits out the rate-limit window before the burst. `runScenario` reads the API key from `process.env.API_KEY` by default, and `runScenarios` does not pass one, so a key cannot be chosen per run yet. ESLint applies to every `.ts` file (150-line files, 40-line functions, complexity 10, no `console`). `harness/` is in `tsconfig.json`; the Docker image does not need the UI.

## Goals / Non-Goals

**Goals:**
- One command, one page, no build step, no new dependencies.
- Same behaviour as the CLI: same scenarios, same pacing, same pass/fail.
- Looks clean: readable table, clear pass/fail colours, works in light and dark.

**Non-Goals:**
- A frontend framework, bundler, or live streaming of results.
- Running in Docker compose or exposing the UI beyond localhost.

## Decisions

**Plain `node:http` server in `harness/ui/server.ts`, run with `tsx`.** Three routes:
- `GET /` → `harness/ui/index.html`.
- `GET /api/scenarios` → `{ scenarios: [{ name, method, path, expectStatus, repeat }], defaults: { baseUrl, apiKey } }`.
- `POST /api/run` with `{ baseUrl, apiKey, name? }` → `{ results, summary, durationMs }`. `name` absent runs all. Unknown `name` → `400` from `selectScenarios`' error.
Express is already a dependency, but plain `http` keeps the UI separate from the service code and is enough for three routes. The server exports a `createHarnessUiServer()` so tests can start it on an ephemeral port; a `require.main` block starts it on `127.0.0.1:${HARNESS_UI_PORT ?? 4000}` and prints the URL.

**The browser calls the UI server, which calls the service.** Calling the service from the browser directly would need CORS on the API and would not get the runner's pacing. The server path reuses `runScenarios` as is.

**Add `apiKey` to `PaceOptions` in `run.ts`** and pass it through to `runScenario`. CLI behaviour stays the same (default still comes from `API_KEY`).

**One static `index.html` with inline CSS and JS.** System font stack, a header with the base URL and API key inputs and a "Run all" button, a summary bar (passed / failed / duration), and a table: status dot, scenario name, `METHOD path`, expected, actual, and a small run button. Pass rows green, fail rows red with the error under the name, pending rows dimmed with a spinner while a run is in flight; buttons disabled during a run. `prefers-color-scheme` for dark mode. A full run takes a few seconds (pacing + burst wait), so a single response with a spinner is fine; no streaming.

**Request details per scenario.** Each row can expand to show the request as raw HTTP: `METHOD <base URL><path>`, headers, a blank line, then the body. `GET /api/scenarios` returns each scenario's own headers, whether the runner adds the API key (`sendsApiKey`, from the same header module the runner uses, so the page cannot disagree with what is sent), the body, and its size in bytes. The page fills in the base URL and `Authorization: Bearer <key>` from its fields, so the preview follows edits. Valid JSON bodies are pretty-printed for reading (the wire body is compact); invalid JSON is shown as is. Bodies over 2 KB are cut, with the full size shown, so the oversize scenario does not put 1 MB in the page.

**Simulated traffic runs in the UI server.** Browsers throttle timers in background tabs (down to about once a minute) and the developer will be looking at Dash0 in another tab, so the page only starts, stops and polls; the server sends. A pure generator in `harness/traffic.ts` (injectable random source and clock) builds batches of 1–20 records that pass the shared `LogRecordSchema`: a fixed set of services with per-level message templates, levels weighted towards `info`, `meta` with service, env, region, host, request id, duration and HTTP status, timestamps at send time, and about 1% of records with `meta.simulateFailure` so the worker's retry and error path shows up too. The controller sends one batch, then waits `1000 / rate` ms with ±40% jitter minus the request's latency; requests are sequential. The rate is 0.2–5 requests/s (default 2), under the default limit of 10 requests per second per key. The repeat-with-cancellable-wait mechanics stay in a generic `loop.ts` (one loop at a time, stop lets the in-flight request finish, `busy` until it does). `GET /api/traffic` returns `{ running, busy, baseUrl, ratePerSec, startedAt, requests, records, byStatus, noResponse, levels, recent, lastRequest }` (`recent`: the last 20 requests with time, records, levels, status and latency; `lastRequest`: method, URL, headers and body of the last batch); `POST /api/traffic/start` `{ baseUrl, apiKey, ratePerSec }`, `POST /api/traffic/stop`. Manual runs and traffic never overlap (409 either way) so they do not compete for the rate limit.

**`make harness-ui` and `pnpm harness:ui`.** The make target documents `HARNESS_UI_PORT`, `BASE_URL` and `API_KEY`.

## Risks / Trade-offs

- [The UI server can send requests to any URL typed in] → It listens on `127.0.0.1` only and is a dev tool; documented in the README.
- [No streaming: the page waits for the whole run] → Runs are a few seconds; a spinner on every pending row shows progress is happening.
- [Two concurrent runs from two tabs could trip the rate limit] → Buttons are disabled during a run in one tab; cross-tab overlap is accepted for a dev tool.
