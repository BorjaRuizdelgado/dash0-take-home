import { describe, expect, it } from 'vitest';
import { scenarios, type Scenario } from '../scenarios';
import { BODY_PREVIEW_BYTES, describeRequest } from './requestPreview';

const base: Scenario = { name: 'probe', request: { method: 'POST', path: '/logs/json' }, expectStatus: 202 };
const withBody = (body: string): Scenario => ({ ...base, request: { ...base.request, body } });

describe('describeRequest', () => {
    it('pretty-prints a JSON body', () => {
        const preview = describeRequest(withBody('[{"level":"info"}]'));
        expect(preview.body).toBe('[\n  {\n    "level": "info"\n  }\n]');
        expect(preview.bodyTruncated).toBe(false);
    });

    it('keeps an invalid JSON body exactly as it is', () => {
        const preview = describeRequest(withBody('[{"timestamp":'));
        expect(preview.body).toBe('[{"timestamp":');
        expect(preview.bodyBytes).toBe(14);
    });

    it('gives a null body and zero bytes when there is no body', () => {
        expect(describeRequest(base)).toMatchObject({ body: null, bodyBytes: 0, bodyTruncated: false });
    });

    it('cuts an oversize body to the preview length and keeps the real byte count', () => {
        const raw = 'é'.repeat(3000);
        const preview = describeRequest(withBody(raw));
        expect(preview.body).toHaveLength(BODY_PREVIEW_BYTES);
        expect(preview.body).toBe(raw.slice(0, BODY_PREVIEW_BYTES));
        expect(preview.bodyBytes).toBe(6000);
        expect(preview.bodyTruncated).toBe(true);
    });

    it('truncates the real oversize body scenario', () => {
        const scenario = scenarios.find((s) => s.name === 'oversize body');
        if (!scenario?.request.body) {
            throw new Error('oversize body scenario has no body');
        }
        const preview = describeRequest(scenario);
        expect(preview.body).toHaveLength(BODY_PREVIEW_BYTES);
        expect(preview.bodyBytes).toBe(Buffer.byteLength(scenario.request.body, 'utf8'));
        expect(preview.bodyTruncated).toBe(true);
    });

    it('reports sendsApiKey false for auth: false', () => {
        expect(describeRequest({ ...base, auth: false }).sendsApiKey).toBe(false);
    });

    it('reports sendsApiKey false for an own Authorization header and leaves it in headers', () => {
        const own: Scenario = { ...base, request: { ...base.request, headers: { authorization: 'Bearer x' } } };
        expect(describeRequest(own)).toMatchObject({ sendsApiKey: false, headers: { authorization: 'Bearer x' } });
    });

    it('defaults repeat to 1 and copies the headers', () => {
        const preview = describeRequest({ ...base, request: { ...base.request, headers: { 'x-a': '1' } } });
        expect(preview.repeat).toBe(1);
        expect(preview.headers).toEqual({ 'x-a': '1' });
    });

    it('returns an empty headers object when the scenario has none', () => {
        expect(describeRequest(base).headers).toEqual({});
    });
});
