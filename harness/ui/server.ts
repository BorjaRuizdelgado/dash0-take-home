import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_API_KEY, DEFAULT_BASE_URL, runScenarios, selectScenarios, summarize } from '../run';
import { scenarios, type Scenario } from '../scenarios';

const MAX_BODY_BYTES = 64 * 1024;
const INDEX_PATH = path.join(__dirname, 'index.html');

/** An error with a status code; its message is sent back to the browser. */
class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly extra: Record<string, unknown> = {},
    ) {
        super(message);
    }
}

interface RunRequest {
    baseUrl: string;
    apiKey?: string;
    name?: string;
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, env: NodeJS.ProcessEnv) => Promise<void> | void;

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

function sendError(res: http.ServerResponse, err: unknown): void {
    if (res.headersSent) {
        res.end();
    } else if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message, ...err.extra });
    } else {
        sendJson(res, 500, { error: errorMessage(err) });
    }
}

function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        // Past the cap, keep draining without buffering so the 413 is not sent mid-upload.
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size <= MAX_BODY_BYTES) {
                chunks.push(chunk);
            }
        });
        req.on('end', () =>
            size > MAX_BODY_BYTES
                ? reject(new HttpError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes`))
                : resolve(Buffer.concat(chunks).toString('utf8')),
        );
        req.on('error', reject);
    });
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
    const text = await readBody(req);
    try {
        return JSON.parse(text);
    } catch {
        throw new HttpError(400, 'Request body is not valid JSON');
    }
}

function isHttpUrl(value: unknown): value is string {
    if (typeof value !== 'string') {
        return false;
    }
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === 'string';
}

/** Checks the body of POST /api/run and returns it typed. */
function validateRunRequest(body: unknown): RunRequest {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new HttpError(400, 'Request body must be a JSON object');
    }
    const { baseUrl, apiKey, name } = body as Record<string, unknown>;
    if (!isHttpUrl(baseUrl)) {
        throw new HttpError(400, 'baseUrl must be an http or https URL');
    }
    if (!isOptionalString(apiKey) || !isOptionalString(name)) {
        throw new HttpError(400, 'apiKey and name must be strings when present');
    }
    return { baseUrl, apiKey, name };
}

function describeScenario(scenario: Scenario) {
    const { method, path: scenarioPath, repeat = 1 } = scenario.request;
    return { name: scenario.name, method, path: scenarioPath, expectStatus: scenario.expectStatus, repeat };
}

function sendScenarios(res: http.ServerResponse, env: NodeJS.ProcessEnv): void {
    sendJson(res, 200, {
        scenarios: scenarios.map(describeScenario),
        defaults: { baseUrl: env.BASE_URL || DEFAULT_BASE_URL, apiKey: env.API_KEY || DEFAULT_API_KEY },
    });
}

function selectOrReject(name: string | undefined): Scenario[] {
    try {
        return selectScenarios(scenarios, name);
    } catch (err) {
        throw new HttpError(400, errorMessage(err), { known: scenarios.map((s) => s.name) });
    }
}

async function runAndSend(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const input = validateRunRequest(await readJsonBody(req));
    const selected = selectOrReject(input.name);
    const startedAt = Date.now();
    const results = await runScenarios(input.baseUrl, selected, { apiKey: input.apiKey || undefined });
    sendJson(res, 200, { results, summary: summarize(results), durationMs: Date.now() - startedAt });
}

async function serveIndex(res: http.ServerResponse): Promise<void> {
    try {
        const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html);
    } catch (err) {
        sendJson(res, 500, { error: errorMessage(err) });
    }
}

const routes = new Map<string, Handler>([
    ['GET /', (_req, res) => serveIndex(res)],
    ['GET /api/scenarios', (_req, res, env) => sendScenarios(res, env)],
    ['POST /api/run', (req, res) => runAndSend(req, res)],
]);

async function dispatch(req: http.IncomingMessage, res: http.ServerResponse, env: NodeJS.ProcessEnv): Promise<void> {
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
    const handler = routes.get(`${req.method} ${pathname}`);
    if (handler === undefined) {
        sendJson(res, 404, { error: 'Not found' });
        return;
    }
    await handler(req, res, env);
}

export function createHarnessUiServer(env: NodeJS.ProcessEnv = process.env): http.Server {
    return http.createServer((req, res) => {
        dispatch(req, res, env).catch((err: unknown) => sendError(res, err));
    });
}

if (require.main === module) {
    const port = Number(process.env.HARNESS_UI_PORT ?? 4000);
    createHarnessUiServer().listen(port, '127.0.0.1', () => {
        process.stdout.write(`Harness UI on http://127.0.0.1:${port}\n`);
    });
}
