import { HttpError } from './http';

export const DEFAULT_RATE_PER_SEC = 2;
const MIN_RATE_PER_SEC = 0.2;
const MAX_RATE_PER_SEC = 5;

export interface RunRequest {
    baseUrl: string;
    apiKey?: string;
    name?: string;
}

export interface TrafficRequest {
    baseUrl: string;
    apiKey?: string;
    ratePerSec: number;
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

function isRatePerSec(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= MIN_RATE_PER_SEC && value <= MAX_RATE_PER_SEC;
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

/** Checks the body of POST /api/traffic/start: a base URL, an optional API key and an optional ratePerSec. */
export function validateTrafficRequest(body: unknown): TrafficRequest {
    const { baseUrl, apiKey } = validateRunRequest(body);
    const raw = (body as Record<string, unknown>).ratePerSec;
    const ratePerSec = raw === undefined ? DEFAULT_RATE_PER_SEC : raw;
    if (!isRatePerSec(ratePerSec)) {
        throw new HttpError(400, `ratePerSec must be a number from ${MIN_RATE_PER_SEC} to ${MAX_RATE_PER_SEC}`);
    }
    return { baseUrl, apiKey, ratePerSec };
}
