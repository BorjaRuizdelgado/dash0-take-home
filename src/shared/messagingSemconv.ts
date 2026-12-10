import { SpanKind } from '@opentelemetry/api';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';

// bullmq-otel names its spans with bullmq.* attributes only. These are the OpenTelemetry messaging semantic
// conventions derived from them, so backends (Dash0's service map) can draw the queue as a messaging hop.
const BULLMQ_QUEUE_NAME = 'bullmq.queue.name';
const BULLMQ_QUEUE_OPERATION = 'bullmq.queue.operation';
const BULLMQ_BULK_COUNT = 'bullmq.job.bulk.count';

type ExportCallback = Parameters<SpanExporter['export']>[1];

function operationTypeOf(kind: SpanKind): string | undefined {
    if (kind === SpanKind.PRODUCER) {
        return 'send';
    }
    if (kind === SpanKind.CONSUMER) {
        return 'process';
    }
    return undefined;
}

/**
 * Adds messaging.* attributes to a finished BullMQ PRODUCER or CONSUMER span. Other spans, and spans without a
 * bullmq queue name, are left unchanged.
 */
export function addMessagingAttributes(span: ReadableSpan): void {
    const operationType = operationTypeOf(span.kind);
    const queueName = span.attributes[BULLMQ_QUEUE_NAME];
    if (!operationType || typeof queueName !== 'string') {
        return;
    }

    span.attributes['messaging.system'] = 'bullmq';
    span.attributes['messaging.destination.name'] = queueName;
    span.attributes['messaging.operation.type'] = operationType;

    const operation = span.attributes[BULLMQ_QUEUE_OPERATION];
    if (typeof operation === 'string') {
        span.attributes['messaging.operation.name'] = operation;
    }
    const bulkCount = span.attributes[BULLMQ_BULK_COUNT];
    if (typeof bulkCount === 'number') {
        span.attributes['messaging.batch.message_count'] = bulkCount;
    }
}

/**
 * Wraps a span exporter and adds the messaging attributes to each span just before it is exported. By export time
 * the span has ended, so every bullmq.* attribute that bullmq sets after span start is present.
 *
 * This is an exporter wrapper rather than a SpanProcessor on purpose: a SpanProcessor using onEnding would need a
 * BatchSpanProcessor (from @opentelemetry/sdk-trace, a devDependency) for the batching, which the production image
 * (pnpm install --prod) would not contain.
 */
export class MessagingSemconvExporter implements SpanExporter {
    constructor(private readonly delegate: SpanExporter) {}

    export(spans: ReadableSpan[], resultCallback: ExportCallback): void {
        spans.forEach(addMessagingAttributes);
        this.delegate.export(spans, resultCallback);
    }

    shutdown(): Promise<void> {
        return this.delegate.shutdown();
    }

    forceFlush(): Promise<void> {
        return this.delegate.forceFlush?.() ?? Promise.resolve();
    }
}
