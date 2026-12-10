import http from 'node:http';

export const MAX_BODY_BYTES = 64 * 1024;

/** An error with a status code; its message is sent back to the browser. */
export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly extra: Record<string, unknown> = {},
    ) {
        super(message);
    }
}

export function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

export function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

export function sendError(res: http.ServerResponse, err: unknown): void {
    if (res.headersSent) {
        res.end();
    } else if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message, ...err.extra });
    } else {
        sendJson(res, 500, { error: errorMessage(err) });
    }
}

export function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        // Past the cap, keep draining without buffering so the 413 is not sent mid-upload.
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size <= MAX_BODY_BYTES) {
                chunks.push(chunk);
            }
        });
        req.on('end', () =>
            size > MAX_BODY_BYTES
                ? reject(new HttpError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes`))
                : resolve(Buffer.concat(chunks).toString('utf8')),
        );
        req.on('error', reject);
    });
}

export async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
    const text = await readBody(req);
    try {
        return JSON.parse(text);
    } catch {
        throw new HttpError(400, 'Request body is not valid JSON');
    }
}
