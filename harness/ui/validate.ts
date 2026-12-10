import { HttpError } from './http';

export const DEFAULT_INTERVAL_MS = 5000;
const MIN_INTERVAL_MS = 1000;
const MAX_INTERVAL_MS = 600000;

export interface RunRequest {
    baseUrl: string;
    apiKey?: string;
    name?: string;
}

export interface LoopRequest {
    baseUrl: string;
    apiKey?: string;
    intervalMs: number;
}

export function isHttpUrl(value: unknown): value is string {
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

export function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === 'string';
}

function isIntervalMs(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= MIN_INTERVAL_MS && value <= MAX_INTERVAL_MS;
}

/** Checks the body of POST /api/run and returns it typed. */
export function validateRunRequest(body: unknown): RunRequest {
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

/** Checks the body of POST /api/loop/start: a run's fields plus an optional intervalMs. */
export function validateLoopRequest(body: unknown): LoopRequest {
    const { baseUrl, apiKey } = validateRunRequest(body);
    const raw = (body as Record<string, unknown>).intervalMs;
    const intervalMs = raw === undefined ? DEFAULT_INTERVAL_MS : raw;
    if (!isIntervalMs(intervalMs)) {
        throw new HttpError(400, `intervalMs must be an integer from ${MIN_INTERVAL_MS} to ${MAX_INTERVAL_MS}`);
    }
    return { baseUrl, apiKey, intervalMs };
}
