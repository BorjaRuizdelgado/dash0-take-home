import { isSpanContextValid, trace } from '@opentelemetry/api';

/**
 * Writes one JSON line for an application log. When called inside an active span, the line also carries
 * trace_id and span_id so it can be correlated with the trace. Never throws.
 */
export function log(
    level: 'info' | 'warn' | 'error',
    message: string,
    fields: Record<string, unknown> = {},
    stream: NodeJS.WriteStream = process.stdout,
): void {
    try {
        const line: Record<string, unknown> = { level, message, ...fields };
        const spanContext = trace.getActiveSpan()?.spanContext();
        if (spanContext && isSpanContextValid(spanContext)) {
            line.trace_id = spanContext.traceId;
            line.span_id = spanContext.spanId;
        }
        stream.write(JSON.stringify(line) + '\n');
    } catch {
        // Logging must never take the process down or change the request outcome.
    }
}
