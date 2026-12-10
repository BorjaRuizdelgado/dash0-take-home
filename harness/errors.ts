/** Pure: error text with its cause, since fetch reports only "fetch failed" and keeps e.g. ECONNREFUSED in `cause`. */
export function describeError(err: unknown): string {
    if (!(err instanceof Error)) {
        return String(err);
    }
    const cause = err.cause instanceof Error ? (err.cause as NodeJS.ErrnoException) : undefined;
    const reason = cause?.code ?? cause?.message;
    return reason ? `${err.message} (${reason})` : err.message;
}
