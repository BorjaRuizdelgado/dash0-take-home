import { describeError } from '../errors';
import { DEFAULT_API_KEY } from '../run';
import { jitteredDelayMs, randomBatch, type Level, type Random, type TrafficRecord } from '../traffic';
import { createLoop } from './loop';
import { emptyCounters, levelCounts, previewRequest, recordRequest, trafficStatus, type Counters, type LevelCounts } from './trafficStats';

export interface TrafficSettings {
    baseUrl: string;
    apiKey?: string;
    ratePerSec: number;
}

export interface SentRequest {
    at: string;
    records: number;
    levels: Record<Level, number>;
    status: number | null;
    latencyMs: number;
    error?: string;
}

export interface LastRequest {
    method: 'POST';
    url: string;
    headers: Record<string, string>;
    /** Pretty-printed JSON, cut to 2048 characters. */
    body: string;
    bodyTruncated: boolean;
}

export interface TrafficStatus {
    running: boolean;
    /** Running, or finishing the request that was in flight when it was stopped. */
    busy: boolean;
    baseUrl: string | null;
    ratePerSec: number | null;
    startedAt: string | null;
    requests: number;
    records: number;
    byStatus: Record<string, number>;
    noResponse: number;
    levels: LevelCounts;
    /** Newest first, at most 20. */
    recent: SentRequest[];
    lastRequest: LastRequest | null;
}

export interface TrafficDeps {
    random?: Random;
    now?: () => Date;
    fetch?: typeof fetch;
}

export interface TrafficController {
    start(settings: TrafficSettings): void;
    stop(): void;
    status(): TrafficStatus;
    isBusy(): boolean;
    idle(): Promise<void>;
}

interface Sender {
    random: Random;
    now: () => Date;
    doFetch: typeof fetch;
}

interface Outcome {
    status: number | null;
    error?: string;
}

async function post(doFetch: typeof fetch, url: string, headers: Record<string, string>, body: string): Promise<Outcome> {
    try {
        const res = await doFetch(url, { method: 'POST', headers, body });
        await res.arrayBuffer();
        return { status: res.status };
    } catch (err) {
        return { status: null, error: describeError(err) };
    }
}

/** Generates one batch, sends it and reports it. Never throws: a failed fetch is reported with `status: null`. */
async function sendBatch(
    sender: Sender,
    settings: TrafficSettings,
    report: (sent: SentRequest, last: LastRequest) => void,
): Promise<SentRequest> {
    const at = sender.now();
    const batch: TrafficRecord[] = randomBatch(sender.random, at);
    const url = `${settings.baseUrl.replace(/\/+$/, '')}/logs/json`;
    const headers = {
        'content-type': 'application/json',
        Authorization: `Bearer ${settings.apiKey || process.env.API_KEY || DEFAULT_API_KEY}`,
    };
    const started = Date.now();
    const outcome = await post(sender.doFetch, url, headers, JSON.stringify(batch));
    const sent: SentRequest = {
        at: at.toISOString(),
        records: batch.length,
        levels: levelCounts(batch),
        status: outcome.status,
        latencyMs: Date.now() - started,
    };
    if (outcome.error !== undefined) {
        sent.error = outcome.error;
    }
    report(sent, previewRequest(url, headers, batch));
    return sent;
}

/** Sends production-like log batches to `<baseUrl>/logs/json` at a steady rate, one request at a time. */
export function createTrafficController(deps: TrafficDeps = {}): TrafficController {
    const sender: Sender = {
        random: deps.random ?? Math.random,
        now: deps.now ?? (() => new Date()),
        doFetch: deps.fetch ?? fetch,
    };
    let counters: Counters = emptyCounters(null);
    // Bumped on each fresh start: a request sent under an earlier start is still sent but no longer counted.
    let session = 0;

    const loop = createLoop<TrafficSettings, SentRequest>({
        runOnce: (settings) => {
            const owner = session;
            return sendBatch(sender, settings, (sent, last) => {
                if (owner === session) {
                    recordRequest(counters, sent, last);
                }
            });
        },
        delayMs: (settings, result) => Math.max(0, jitteredDelayMs(settings.ratePerSec, sender.random) - (result?.latencyMs ?? 0)),
        now: sender.now,
    });

    return {
        start(settings) {
            // Only a start from stopped resets the totals; a start while running just swaps the settings.
            if (!loop.isRunning()) {
                session += 1;
                counters = emptyCounters(sender.now().toISOString());
            }
            loop.start(settings);
        },
        stop: () => loop.stop(),
        status: () => trafficStatus(loop.status(), counters),
        isBusy: () => loop.isBusy(),
        idle: () => loop.idle(),
    };
}
