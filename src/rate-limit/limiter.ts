import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';

export interface RateLimitOptions {
    limit: number;
    windowMs: number;
}

/**
 * Per-API-key fixed-window limiter. Must run after the auth middleware, which
 * sets `res.locals.apiKeyId`; unauthenticated requests never reach it, so they
 * create no limiter state.
 */
export function createRateLimiter({ limit, windowMs }: RateLimitOptions): RequestHandler {
    return rateLimit({
        limit,
        windowMs,
        keyGenerator: (_req, res) => res.locals.apiKeyId,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (_req, res, _next, options) => {
            res.status(options.statusCode).json({ error: 'Too many requests' });
        },
    });
}
