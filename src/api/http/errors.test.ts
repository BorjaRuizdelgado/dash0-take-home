import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createMemoryKeyStore } from '../auth/keyStore';
import type { LogSink } from '../logs/sink';
import { QueueFullError, QueueUnavailableError } from '../queue/errors';

const AUTH = 'Bearer dev-key-change-me';
const keyStore = createMemoryKeyStore([{ id: 'demo', key: 'dev-key-change-me' }]);
const sink: LogSink = { push: async () => undefined };

function setup(bodyLimit = 1024 * 1024, sinkOverride: LogSink = sink) {
    return createApp(sinkOverride, { bodyLimit, maxBatchSize: 1000, keyStore, rateLimit: { limit: 1000, windowMs: 1000 } });
}

function failingSink(error: Error): LogSink {
    return {
        push: async () => {
            throw error;
        },
    };
}

const VALID_BATCH = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello' }];

afterEach(() => {
    vi.restoreAllMocks();
});

describe('server-side failure logging', () => {
    it('writes an error log line to stderr for a 500', async () => {
        const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        const app = setup(1024 * 1024, failingSink(new Error('boom')));

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send(VALID_BATCH);

        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Internal server error' });
        expect(write).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(write.mock.calls[0][0]))).toMatchObject({
            level: 'error',
            message: 'Request failed',
            status: 500,
            error: 'boom',
        });
    });

    it('writes an error log line to stderr for a QueueUnavailableError (503)', async () => {
        const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        const app = setup(1024 * 1024, failingSink(new QueueUnavailableError('Queue unavailable')));

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send(VALID_BATCH);

        expect(res.status).toBe(503);
        expect(res.body).toEqual({ error: 'Queue unavailable' });
        expect(write).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(write.mock.calls[0][0]))).toMatchObject({
            level: 'error',
            message: 'Request failed',
            status: 503,
            error: 'Queue unavailable',
        });
    });

    it('returns 503 with Retry-After for a QueueFullError without writing a log line', async () => {
        const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        const app = setup(1024 * 1024, failingSink(new QueueFullError('Queue full')));

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send(VALID_BATCH);

        expect(res.status).toBe(503);
        expect(res.headers['retry-after']).toBe('5');
        expect(res.body).toEqual({ error: 'Queue full' });
        expect(write).not.toHaveBeenCalled();
    });

    it('does not write a log line for 4xx responses', async () => {
        const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

        await request(setup()).get('/does-not-exist');
        await request(setup()).post('/logs/json').set('Authorization', AUTH).set('Content-Type', 'application/json').send('{"not": valid');
        await request(setup()).post('/logs/json').set('Authorization', AUTH).send([{ level: 'info' }]);

        expect(write).not.toHaveBeenCalled();
    });
});

describe('JSON error responses', () => {
    it('returns a JSON 404 for an unknown route', async () => {
        const res = await request(setup()).get('/does-not-exist');

        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toContain('/does-not-exist');
    });

    it('returns a JSON 404 for an unknown route even without auth', async () => {
        const res = await request(setup()).post('/does-not-exist').send('{"not": valid');

        expect(res.status).toBe(404);
        expect(res.body.error).toContain('/does-not-exist');
    });

    it('returns a JSON 404 for a known path with the wrong method', async () => {
        const res = await request(setup()).get('/logs/json').set('Authorization', AUTH);

        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/application\/json/);
    });

    it('returns a JSON 400 for a malformed JSON body', async () => {
        const res = await request(setup())
            .post('/logs/json')
            .set('Authorization', AUTH)
            .set('Content-Type', 'application/json')
            .send('{"not": valid');

        expect(res.status).toBe(400);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toEqual(expect.any(String));
    });

    it('returns a JSON 401 for a malformed JSON body without auth (body is not parsed)', async () => {
        const res = await request(setup())
            .post('/logs/json')
            .set('Content-Type', 'application/json')
            .send('{"not": valid');

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'Unauthorized' });
    });

    it('returns a JSON 413 for a body over the configured limit', async () => {
        const app = setup(100);
        const big = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'x'.repeat(500) }];

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send(big);

        expect(res.status).toBe(413);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toEqual(expect.any(String));
    });
});
