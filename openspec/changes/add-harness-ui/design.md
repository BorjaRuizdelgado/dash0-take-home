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

**`make harness-ui` and `pnpm harness:ui`.** The make target documents `HARNESS_UI_PORT`, `BASE_URL` and `API_KEY`.

## Risks / Trade-offs

- [The UI server can send requests to any URL typed in] → It listens on `127.0.0.1` only and is a dev tool; documented in the README.
- [No streaming: the page waits for the whole run] → Runs are a few seconds; a spinner on every pending row shows progress is happening.
- [Two concurrent runs from two tabs could trip the rate limit] → Buttons are disabled during a run in one tab; cross-tab overlap is accepted for a dev tool.
