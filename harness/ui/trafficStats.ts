import { LEVEL_WEIGHTS, type Level, type TrafficRecord } from '../traffic';
import type { LoopStatus } from './loop';
import type { LastRequest, SentRequest, TrafficSettings, TrafficStatus } from './trafficController';

export const RECENT_LIMIT = 20;
export const BODY_PREVIEW_CHARS = 2048;

const LEVELS = Object.keys(LEVEL_WEIGHTS) as Level[];

export type LevelCounts = Record<Level, number>;

/** Totals for one traffic session. A fresh start replaces them with empty ones. */
export interface Counters {
    startedAt: string | null;
    requests: number;
    records: number;
    byStatus: Record<string, number>;
    noResponse: number;
    levels: LevelCounts;
    recent: SentRequest[];
    lastRequest: LastRequest | null;
}

export function emptyLevels(): LevelCounts {
    return { debug: 0, info: 0, warn: 0, error: 0 };
}

export function emptyCounters(startedAt: string | null): Counters {
    return { startedAt, requests: 0, records: 0, byStatus: {}, noResponse: 0, levels: emptyLevels(), recent: [], lastRequest: null };
}

/** Pure: how many records of each level the batch holds. */
export function levelCounts(batch: TrafficRecord[]): LevelCounts {
    const counts = emptyLevels();
    for (const record of batch) {
        counts[record.level] += 1;
    }
    return counts;
}

/** The last request as the page shows it: pretty-printed JSON, cut to BODY_PREVIEW_CHARS. */
export function previewRequest(url: string, headers: Record<string, string>, batch: TrafficRecord[]): LastRequest {
    const pretty = JSON.stringify(batch, null, 2);
    return {
        method: 'POST',
        url,
        headers,
        body: pretty.slice(0, BODY_PREVIEW_CHARS),
        bodyTruncated: pretty.length > BODY_PREVIEW_CHARS,
    };
}

/** Adds one attempted request to the totals; `status` null counts as no response. */
export function recordRequest(counters: Counters, sent: SentRequest, last: LastRequest): void {
    counters.requests += 1;
    counters.records += sent.records;
    if (sent.status === null) {
        counters.noResponse += 1;
    } else {
        const key = String(sent.status);
        counters.byStatus[key] = (counters.byStatus[key] ?? 0) + 1;
    }
    for (const level of LEVELS) {
        counters.levels[level] += sent.levels[level];
    }
    counters.recent = [sent, ...counters.recent].slice(0, RECENT_LIMIT);
    counters.lastRequest = last;
}

/** The status the page sees: loop state plus the totals. lastRequest shows the Authorization header as sent, like the request preview. */
export function trafficStatus(loop: LoopStatus<TrafficSettings, SentRequest>, counters: Counters): TrafficStatus {
    const { startedAt, requests, records, byStatus, noResponse, levels, recent, lastRequest } = structuredClone(counters);
    return {
        running: loop.running,
        busy: loop.busy,
        baseUrl: loop.settings?.baseUrl ?? null,
        ratePerSec: loop.settings?.ratePerSec ?? null,
        startedAt,
        requests,
        records,
        byStatus,
        noResponse,
        levels,
        recent,
        lastRequest,
    };
}
