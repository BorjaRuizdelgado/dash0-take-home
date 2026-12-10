import type { RequestHandler } from 'express';
import type { KeyStore } from './keyStore';

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/**
 * Requires `Authorization: Bearer <api-key>` with a key known to the store.
 * On success sets `res.locals.apiKeyId` and calls next(); otherwise responds 401.
 * The raw key is never logged or stored.
 */
export function createAuthMiddleware(keyStore: KeyStore): RequestHandler {
    return (req, res, next) => {
        const header = req.get('authorization') ?? '';
        const match = BEARER.exec(header);
        const apiKeyId = match ? keyStore.resolve(match[1]) : undefined;

        if (apiKeyId === undefined) {
            res.set('WWW-Authenticate', 'Bearer');
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        res.locals.apiKeyId = apiKeyId;
        next();
    };
}
