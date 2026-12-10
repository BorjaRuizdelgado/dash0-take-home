import type { ErrorRequestHandler, RequestHandler } from 'express';
import { QueueFullError, QueueUnavailableError } from '../queue/errors';
import { log } from '../../shared/log';

// Clients retry a full queue after this many seconds. A fixed hint, not a drain-time estimate.
export const QUEUE_FULL_RETRY_AFTER_SECONDS = 5;

export const notFoundHandler: RequestHandler = (req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
};

function statusOf(err: { status?: unknown; statusCode?: unknown }): number {
    const status = Number(err.status ?? err.statusCode);
    return status >= 400 && status < 600 ? status : 500;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) {
        next(err);
        return;
    }
    if (err instanceof QueueUnavailableError) {
        log('error', 'Request failed', { status: 503, error: err.message }, process.stderr);
        res.status(503).json({ error: 'Queue unavailable' });
        return;
    }
    if (err instanceof QueueFullError) {
        res.set('Retry-After', String(QUEUE_FULL_RETRY_AFTER_SECONDS)).status(503).json({ error: 'Queue full' });
        return;
    }
    const status = statusOf(err);
    if (status >= 500) {
        log('error', 'Request failed', { status, error: err.message }, process.stderr);
    }
    const message = status >= 500 ? 'Internal server error' : String(err.message);
    res.status(status).json({ error: message });
};
