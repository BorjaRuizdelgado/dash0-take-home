import type { Server } from 'node:http';

// Docker's default stop grace period is 10 s; the whole shutdown must fit inside it.
export const SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * Stops accepting connections and waits for in-flight requests to finish. After timeoutMs, the remaining
 * connections are destroyed so the promise always settles. Rejects only if server.close() itself fails.
 */
export async function closeServer(server: Server, timeoutMs: number): Promise<void> {
    const closed = new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
    });
    server.closeIdleConnections();

    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    try {
        const outcome = await Promise.race([closed.then(() => 'closed' as const), timedOut]);
        if (outcome === 'timeout') {
            server.closeAllConnections();
        }
    } finally {
        clearTimeout(timer);
    }
}
