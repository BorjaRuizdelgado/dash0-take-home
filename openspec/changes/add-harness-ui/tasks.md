# Tasks

## 1. Runner: per-run API key

- [x] 1.1 Add optional `apiKey` to `PaceOptions` in `harness/run.ts` and pass it to `runScenario`; add a `harness/run.test.ts` case that a key passed in options is sent as `Authorization: Bearer <key>`. Verify `pnpm test harness/run.test.ts` passes and `make harness` output is unchanged.

## 2. UI server

- [x] 2.1 Create `harness/ui/server.ts` with `createHarnessUiServer()` (plain `node:http`) serving `GET /`, `GET /api/scenarios` and `POST /api/run` as in design.md, reusing `selectScenarios`, `runScenarios` and `summarize`; unknown scenario → `400` with known names; a `require.main` block listens on `127.0.0.1:${HARNESS_UI_PORT ?? 4000}` and prints the URL. Verify `pnpm lint` and `pnpm typecheck` pass.
- [x] 2.2 Add `harness/ui/server.test.ts`: start the UI server and `createApp()` on ephemeral ports; check `GET /api/scenarios` lists every scenario with defaults, `POST /api/run` with one `name` returns one passing result, an unknown name returns `400`, and an unreachable base URL returns a failed result with an error. Verify `pnpm test` passes.

## 3. Page

- [x] 3.1 Create `harness/ui/index.html` (inline CSS/JS, no dependencies): base URL and API key inputs prefilled from `/api/scenarios` defaults, "Run all" button, summary bar (passed / failed / duration), scenario table with status dot, name, `METHOD path`, expected, actual, error text and a per-row run button; spinners and disabled buttons during a run; light and dark via `prefers-color-scheme`. Verify by running the UI against `make up` and checking "Run all" shows every scenario passing, a single-row run updates only that row, and `make down` then "Run all" shows connection errors.

## 4. Entry points and docs

- [x] 4.1 Add `"harness:ui": "tsx harness/ui/server.ts"` to `package.json` and a `harness-ui` Makefile target (in `.PHONY`, with a `##` help line naming `HARNESS_UI_PORT`, `BASE_URL`, `API_KEY`). Verify `make help` lists it and `make harness-ui` prints `http://127.0.0.1:4000`.
- [x] 4.2 Add a short "Harness UI" subsection to the README's request harness section (command, port, env defaults, localhost-only note) and verify the documented command works as written.
- [x] 4.3 Run `make check` and verify it passes.

## 5. Request details

- [x] 5.1 Move `buildHeaders` from `harness/run.ts` into `harness/headers.ts` and add `sendsApiKey(scenario)` (used by `buildHeaders`); add `harness/ui/requestPreview.ts` with a pure `describeRequest(scenario)` (method, path, own headers, `sendsApiKey`, body cut at 2 KB with `bodyBytes` and `bodyTruncated`, JSON pretty-printed when valid, `repeat`); `GET /api/scenarios` returns it per scenario. Unit tests for both modules, server test updated. Verify `make check` passes.
- [x] 5.2 In `harness/ui/index.html`, add a per-row toggle and an "Expand all" control that show the request as raw HTTP (`METHOD url`, headers, blank line, body, "×N concurrent" for bursts, truncation note), with the URL and `Authorization` value following the base URL and API key fields. Verify in a browser that the preview matches the request and follows field edits.

## 6. Keep sending

- [x] 6.1 Add a loop controller in `harness/ui/` (start/stop/status, injectable run and sleep, cancellable wait, in-flight run finishes on stop) and the `GET /api/loop`, `POST /api/loop/start`, `POST /api/loop/stop` routes as in design.md; `POST /api/run` answers `409` while the loop runs. Unit tests for the controller (iterations, interval, stop during wait, restart replaces settings) and server tests for the routes and the `409`. Verify `make check` passes.
- [ ] 6.2 On the page, add a "Keep sending" toggle with an interval field (seconds, default 5): it starts and stops the server loop, disables manual runs and the inputs while running, polls `GET /api/loop` every second to show "Sending every Ns · run #K" and the latest results in the table and summary, and reads the loop state on load. Verify in a browser against the running API that runs repeat, the table updates, a reload shows the running loop, and Stop ends it.
- [ ] 6.3 Add the keep-sending mode to the README's Harness UI subsection (what it does, interval, runs in the UI server so it continues in a background tab, stops with Stop or when the server exits) and run `make check`.

