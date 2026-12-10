import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_API_KEY, DEFAULT_BASE_URL, runScenarios, selectScenarios, summarize } from '../run';
import { scenarios, type Scenario } from '../scenarios';
import { errorMessage, HttpError, readJsonBody, sendError, sendJson } from './http';
import { createLoop, type LoopController, type RunReport } from './loop';
import { describeRequest } from './requestPreview';
import { validateLoopRequest, validateRunRequest } from './validate';

const INDEX_PATH = path.join(__dirname, 'index.html');
const KEEP_SENDING_ON = 'Keep sending is on (or finishing its last run); stop it before running manually.';
const RUN_IN_PROGRESS = 'A run is already in progress; try again when it finishes.';

interface Context {
    env: NodeJS.ProcessEnv;
    loop: LoopController;
    /** Manual runs in flight, so a manual run and the loop never overlap and trip the rate limit. */
    manual: { active: number };
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, ctx: Context) => Promise<void> | void;

function sendScenarios(res: http.ServerResponse, env: NodeJS.ProcessEnv): void {
    sendJson(res, 200, {
        scenarios: scenarios.map(describeRequest),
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

/** Runs the selected scenarios once and times the whole run. Shared by POST /api/run and the loop. */
async function runSuite(baseUrl: string, apiKey: string | undefined, selected: Scenario[]): Promise<RunReport> {
    const started = Date.now();
    const results = await runScenarios(baseUrl, selected, { apiKey: apiKey || undefined });
    return { results, summary: summarize(results), durationMs: Date.now() - started };
}

async function runAndSend(req: http.IncomingMessage, res: http.ServerResponse, ctx: Context): Promise<void> {
    if (ctx.loop.isBusy() || ctx.manual.active > 0) {
        sendJson(res, 409, { error: ctx.loop.isBusy() ? KEEP_SENDING_ON : RUN_IN_PROGRESS });
        return;
    }
    ctx.manual.active += 1;
    try {
        const input = validateRunRequest(await readJsonBody(req));
        const selected = selectOrReject(input.name);
        sendJson(res, 200, await runSuite(input.baseUrl, input.apiKey, selected));
    } finally {
        ctx.manual.active -= 1;
    }
}

async function startLoopAndSend(req: http.IncomingMessage, res: http.ServerResponse, ctx: Context): Promise<void> {
    const input = validateLoopRequest(await readJsonBody(req));
    if (ctx.manual.active > 0) {
        sendJson(res, 409, { error: RUN_IN_PROGRESS });
        return;
    }
    ctx.loop.start({ baseUrl: input.baseUrl, apiKey: input.apiKey, intervalMs: input.intervalMs });
    sendJson(res, 200, ctx.loop.status());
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
    ['GET /api/scenarios', (_req, res, ctx) => sendScenarios(res, ctx.env)],
    ['POST /api/run', (req, res, ctx) => runAndSend(req, res, ctx)],
    ['GET /api/loop', (_req, res, ctx) => sendJson(res, 200, ctx.loop.status())],
    ['POST /api/loop/start', (req, res, ctx) => startLoopAndSend(req, res, ctx)],
    [
        'POST /api/loop/stop',
        (_req, res, ctx) => {
            ctx.loop.stop();
            sendJson(res, 200, ctx.loop.status());
        },
    ],
]);

async function dispatch(req: http.IncomingMessage, res: http.ServerResponse, ctx: Context): Promise<void> {
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
    const handler = routes.get(`${req.method} ${pathname}`);
    if (handler === undefined) {
        sendJson(res, 404, { error: 'Not found' });
        return;
    }
    await handler(req, res, ctx);
}

export function createHarnessUiServer(env: NodeJS.ProcessEnv = process.env): http.Server {
    const loop = createLoop({ runOnce: ({ baseUrl, apiKey }) => runSuite(baseUrl, apiKey, scenarios) });
    const ctx: Context = { env, loop, manual: { active: 0 } };
    const server = http.createServer((req, res) => {
        dispatch(req, res, ctx).catch((err: unknown) => sendError(res, err));
    });
    server.on('close', () => loop.stop());
    return server;
}

if (require.main === module) {
    const port = Number(process.env.HARNESS_UI_PORT ?? 4000);
    createHarnessUiServer().listen(port, '127.0.0.1', () => {
        process.stdout.write(`Harness UI on http://127.0.0.1:${port}\n`);
    });
}
