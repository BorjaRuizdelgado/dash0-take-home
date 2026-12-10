import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_API_KEY, DEFAULT_BASE_URL, runScenarios, selectScenarios, summarize, type ScenarioResult, type Summary } from '../run';
import { scenarios, type Scenario } from '../scenarios';
import { errorMessage, HttpError, readJsonBody, sendError, sendJson } from './http';
import { describeRequest } from './requestPreview';
import { createTrafficController, type TrafficController } from './trafficController';
import { validateRunRequest, validateTrafficRequest } from './validate';

interface RunReport {
    results: ScenarioResult[];
    summary: Summary;
    durationMs: number;
}

const INDEX_PATH = path.join(__dirname, 'index.html');
const TRAFFIC_ON = 'Traffic simulation is on (or finishing its last request); stop it before running manually.';
const RUN_IN_PROGRESS = 'A run is already in progress; try again when it finishes.';

interface Context {
    env: NodeJS.ProcessEnv;
    traffic: TrafficController;
    /** Manual runs in flight, so a manual run and the traffic never overlap and trip the rate limit. */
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

/** Runs the selected scenarios once and times the whole run. Used by POST /api/run. */
async function runSuite(baseUrl: string, apiKey: string | undefined, selected: Scenario[]): Promise<RunReport> {
    const started = Date.now();
    const results = await runScenarios(baseUrl, selected, { apiKey: apiKey || undefined });
    return { results, summary: summarize(results), durationMs: Date.now() - started };
}

async function runAndSend(req: http.IncomingMessage, res: http.ServerResponse, ctx: Context): Promise<void> {
    if (ctx.traffic.isBusy() || ctx.manual.active > 0) {
        sendJson(res, 409, { error: ctx.traffic.isBusy() ? TRAFFIC_ON : RUN_IN_PROGRESS });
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

async function startTrafficAndSend(req: http.IncomingMessage, res: http.ServerResponse, ctx: Context): Promise<void> {
    const input = validateTrafficRequest(await readJsonBody(req));
    if (ctx.manual.active > 0) {
        sendJson(res, 409, { error: RUN_IN_PROGRESS });
        return;
    }
    ctx.traffic.start({ baseUrl: input.baseUrl, apiKey: input.apiKey, ratePerSec: input.ratePerSec });
    sendJson(res, 200, ctx.traffic.status());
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
    ['GET /api/traffic', (_req, res, ctx) => sendJson(res, 200, ctx.traffic.status())],
    ['POST /api/traffic/start', (req, res, ctx) => startTrafficAndSend(req, res, ctx)],
    [
        'POST /api/traffic/stop',
        (_req, res, ctx) => {
            ctx.traffic.stop();
            sendJson(res, 200, ctx.traffic.status());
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
    const ctx: Context = { env, traffic: createTrafficController(), manual: { active: 0 } };
    const server = http.createServer((req, res) => {
        dispatch(req, res, ctx).catch((err: unknown) => sendError(res, err));
    });
    server.on('close', () => ctx.traffic.stop());
    return server;
}

if (require.main === module) {
    const port = Number(process.env.HARNESS_UI_PORT ?? 4000);
    createHarnessUiServer().listen(port, '127.0.0.1', () => {
        process.stdout.write(`Harness UI on http://127.0.0.1:${port}\n`);
    });
}
