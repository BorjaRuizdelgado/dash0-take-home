import { rateLimit, type Logger, type Store } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { log } from '../../shared/log';

export interface RateLimitOptions {
    limit: number;
    windowMs: number;
}

// Keeps the underlying error even when the library passes its own message (e.g. "error from store, allowing request").
function logLimiterEvent(level: 'warn' | 'error', err: unknown, message?: string): void {
    const error = err instanceof Error ? err.message : String(err);
    log(level, `Rate limiter ${level}: ${message ?? error}`, { error }, process.stderr);
}

// Routes express-rate-limit's own warnings and errors through the JSON logger instead of console.
const limiterLogger: Logger = {
    error: (err, message) => logLimiterEvent('error', err, message),
    warn: (err, message) => logLimiterEvent('warn', err, message),
};

/**
 * Per-API-key fixed-window limiter. Must run after the auth middleware, which
 * sets `res.locals.apiKeyId`; unauthenticated requests never reach it, so they
 * create no limiter state.
 *
 * With a `store` (shared across replicas), counts live in that store. When the
 * store throws, the request is let through (fail open) and the error is logged.
 * Without one, express-rate-limit's in-process MemoryStore is used.
 */
export function createRateLimiter({ limit, windowMs }: RateLimitOptions, store?: Store): RequestHandler {
    return rateLimit({
        limit,
        windowMs,
        store,
        passOnStoreError: true,
        logger: limiterLogger,
        keyGenerator: (_req, res) => res.locals.apiKeyId,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (_req, res, _next, options) => {
            res.status(options.statusCode).json({ error: 'Too many requests' });
        },
    });
}
