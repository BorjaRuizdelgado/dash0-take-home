import type { ErrorRequestHandler, RequestHandler } from 'express';
import { QueueUnavailableError } from '../queue/errors';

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
        res.status(503).json({ error: 'Queue unavailable' });
        return;
    }
    const status = statusOf(err);
    const message = status >= 500 ? 'Internal server error' : String(err.message);
    res.status(status).json({ error: message });
};
