// Request scenarios for the log ingestion API. Add a scenario by appending an entry
// to `scenarios`; the runner in run.ts needs no changes.

export interface ScenarioRequest {
    method: string;
    path: string;
    headers?: Record<string, string>;
    /** Raw request body, already serialised (lets a scenario send invalid JSON). */
    body?: string;
    /** Number of concurrent sends (default 1). The scenario passes if any response has the expected status. */
    repeat?: number;
}

export interface Scenario {
    name: string;
    request: ScenarioRequest;
    expectStatus: number;
    /** Send `Authorization` with the harness API key (default true). Set false for no-auth scenarios. */
    auth?: boolean;
}

/** Must exceed the service's default body limit (config.bodyLimit, 1 MB). */
export const OVERSIZE_BODY_BYTES = 1024 * 1024 + 1024;

const JSON_HEADERS = { 'content-type': 'application/json' };
const INGEST_PATH = '/logs/json';

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello', ...overrides };
}

function jsonPost(name: string, body: unknown, expectStatus: number): Scenario {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return {
        name,
        request: { method: 'POST', path: INGEST_PATH, headers: JSON_HEADERS, body: raw },
        expectStatus,
    };
}

export const scenarios: Scenario[] = [
    jsonPost('single record', [record({ meta: { service: 'disk-monitor' } })], 202),
    jsonPost('single record without meta', [record()], 202),
    jsonPost('batch of three', [record(), record({ level: 'warn' }), record({ level: 'error', meta: { service: 'api' } })], 202),
    // Accepted by the API; the worker then fails all 4 attempts (1 try plus 3 retries), which exercises retries and error spans.
    jsonPost('simulated failure', [record({ level: 'error', meta: { service: 'harness', simulateFailure: true } })], 202),
    jsonPost('bad JSON', '[{"timestamp":', 400),
    jsonPost('non-array object', record(), 400),
    jsonPost('empty array', [], 400),
    jsonPost('bad level', [record({ level: 'verbose' })], 400),
    jsonPost('bad timestamp', [record({ timestamp: 'yesterday' })], 400),
    jsonPost('missing message', [{ timestamp: '2024-11-01T12:00:00Z', level: 'info' }], 400),
    jsonPost('extra field', [record({ host: 'prod-server-1' })], 400),
    jsonPost('one bad record in batch', [record(), record({ level: 'verbose' }), record()], 400),
    jsonPost('oversize body', [record({ message: 'x'.repeat(OVERSIZE_BODY_BYTES) })], 413),
    { name: 'unknown route', request: { method: 'GET', path: '/no-such-route' }, expectStatus: 404 },
    { ...jsonPost('missing API key', [record()], 401), auth: false },
    {
        name: 'invalid API key',
        request: {
            method: 'POST',
            path: INGEST_PATH,
            headers: { ...JSON_HEADERS, Authorization: 'Bearer not-a-real-key' },
            body: JSON.stringify([record()]),
        },
        expectStatus: 401,
    },
    jsonPost('valid API key', [record()], 202),
    // Must stay last: the runner waits out the rate-limit window before it. Must exceed config.rateLimit.limit (10).
    {
        name: 'rate limit burst',
        request: { ...jsonPost('rate limit burst', [record()], 429).request, repeat: 15 },
        expectStatus: 429,
    },
];
