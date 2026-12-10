import { sendsApiKey } from '../headers';
import type { Scenario } from '../scenarios';

export const BODY_PREVIEW_BYTES = 2048;

export interface RequestPreview {
    name: string;
    method: string;
    path: string;
    expectStatus: number;
    repeat: number;
    /** The scenario's own headers; the API key is not included. */
    headers: Record<string, string>;
    /** Whether the page adds its API key as a bearer token. */
    sendsApiKey: boolean;
    body: string | null;
    bodyBytes: number;
    bodyTruncated: boolean;
}

/** Pretty-prints a JSON body; anything that does not parse is returned unchanged. */
function prettyJson(raw: string): string {
    try {
        return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
        return raw;
    }
}

/** Pure: the body as the page shows it: a truncated raw prefix when oversized, otherwise pretty-printed JSON. */
function previewBody(raw: string, bytes: number): { body: string; bodyTruncated: boolean } {
    if (bytes > BODY_PREVIEW_BYTES) {
        return { body: raw.slice(0, BODY_PREVIEW_BYTES), bodyTruncated: true };
    }
    return { body: prettyJson(raw), bodyTruncated: false };
}

/** Pure: describes the request a scenario sends, for the harness UI. */
export function describeRequest(scenario: Scenario): RequestPreview {
    const { method, path, headers, body, repeat = 1 } = scenario.request;
    const bodyBytes = body === undefined ? 0 : Buffer.byteLength(body, 'utf8');
    const preview = body === undefined ? { body: null, bodyTruncated: false } : previewBody(body, bodyBytes);
    return {
        name: scenario.name,
        method,
        path,
        expectStatus: scenario.expectStatus,
        repeat,
        headers: { ...(headers ?? {}) },
        sendsApiKey: sendsApiKey(scenario),
        ...preview,
        bodyBytes,
    };
}
