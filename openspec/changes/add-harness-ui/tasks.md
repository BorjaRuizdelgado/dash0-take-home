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

## 6. Simulated traffic

- [ ] 6.1 Add `harness/traffic.ts`: a pure generator of random valid log batches (services, weighted levels, message templates, meta, ~1% `simulateFailure`) and a jittered delay helper, with an injectable random source and clock. Tests: every record passes `LogRecordSchema`, batch sizes stay in 1–20, a seeded source is deterministic, levels follow the weights roughly, delays stay within the jitter band. Verify `make check` passes.
- [ ] 6.2 Make `harness/ui/loop.ts` generic over the run result and delay, and replace the scenario loop with a traffic controller and `GET /api/traffic`, `POST /api/traffic/start`, `POST /api/traffic/stop` as in design.md (409 both ways with manual runs). Controller and server tests (counts, byStatus, recent capped at 20, rate validation, a live run against `createApp()` that only gets `202`). Verify `make check` passes.
- [ ] 6.3 Replace the page's "Keep sending" controls with "Simulate traffic" and a "Requests/s" field, and a live panel (running time, requests, records, actual rate, responses by status, level counts, recent requests table, last request as raw HTTP) polled every second and restored on reload. Update the README. Verify in a browser against the running API that traffic flows with only `202`s, the panel updates, a reload shows it running, and Stop ends it.
