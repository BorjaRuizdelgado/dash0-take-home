export class QueueUnavailableError extends Error {
    readonly status = 503;

    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'QueueUnavailableError';
    }
}
