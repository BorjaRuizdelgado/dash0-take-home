import { parseIntEnv } from '../shared/env';

function parseFailureRate(raw: string | undefined): number {
    if (raw === undefined || raw.trim() === '') {
        return 0;
    }
    const rate = Number(raw);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
        throw new Error(`WORKER_FAILURE_RATE must be a number between 0 and 1, got "${raw}"`);
    }
    return rate;
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env) {
    return {
        redisUrl: env.REDIS_URL || undefined,
        concurrency: parseIntEnv(env, 'WORKER_CONCURRENCY', { default: 5, min: 1 }),
        // Share of attempts that fail on purpose, to exercise retries and error spans. 0 disables it.
        failureRate: parseFailureRate(env.WORKER_FAILURE_RATE),
    };
}
