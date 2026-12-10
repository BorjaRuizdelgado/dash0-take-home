# Proposal

## Why

Running the request harness today means remembering `make harness` plus the `SCENARIO`, `BASE_URL` and `API_KEY` variables, then reading PASS/FAIL lines in the terminal. A small local web page that lists the scenarios, runs all or one with a click, and shows the results clearly makes manual testing and demos much simpler.

## What Changes

- Add a small local web UI for the existing harness, started with `make harness-ui` (and `pnpm harness:ui`). It binds to `127.0.0.1` only, on port `4000` by default (`HARNESS_UI_PORT`).
- The page lists every scenario from `harness/scenarios.ts` with its method, path and expected status. It has editable base URL and API key fields (defaults: `BASE_URL`/`API_KEY` env, else `http://localhost:8080` and the dev key), a "Run all" button, and a run button per scenario.
- Results show per scenario: pass/fail, expected vs actual status, and any error (for example, connection refused), plus a summary of passed/failed and run time.
- The page is one static HTML file with inline CSS and JS: no frontend framework, no build step, no new dependencies. The server is plain `node:http` and reuses the existing runner (`runScenarios`, pacing, burst handling) so the UI and CLI behave the same.
- The runner accepts the API key as an option so the UI can override it per run; the CLI keeps reading `API_KEY` from the environment.
- README: a short section on the UI.
- Out of scope: editing or adding scenarios from the UI, run history, streaming results while a run is in progress, auth on the UI server, serving the UI from Docker compose.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `dev-workflow`: adds a requirement for a local web UI to run the request harness, with a Makefile target. The existing CLI harness requirement is unchanged.

## Impact

- Code: new `harness/ui/server.ts` (HTTP server + handlers), new `harness/ui/index.html` (page), small change in `harness/run.ts` (optional `apiKey` in run options).
- Tests: new `harness/ui/server.test.ts`; existing `harness/run.test.ts` gets a case for the API key option.
- Files: `package.json` (script), `Makefile` (target), `README.md`.
- Dependencies: none.
