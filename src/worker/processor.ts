import { type Span, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Job } from 'bullmq';
import type { LogRecord } from '../shared/logRecord';
import { jobDuration, jobsFailed } from '../shared/metrics';

export interface ProcessorDeps {
    minDelayMs?: number;
    maxDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    write?: (line: string) => void;
    getQueueDepth?: () => Promise<number>;
}

type ProcessorJob = Pick<Job<LogRecord>, 'data' | 'attemptsMade'>;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Starts the lookup without awaiting it, so it runs alongside the processing delay. Never rejects: a failed lookup
// must not fail the job, so it resolves to undefined and the attribute is omitted.
function startQueueDepthLookup(getQueueDepth: ProcessorDeps['getQueueDepth']): Promise<number | undefined> {
    if (!getQueueDepth) {
        return Promise.resolve(undefined);
    }
    return Promise.resolve()
        .then(() => getQueueDepth())
        .catch(() => undefined);
}

function describeJob(span: Span, job: ProcessorJob): void {
    span.setAttributes({ 'log.level': job.data.level, 'worker.retry_count': job.attemptsMade });
    const service = job.data.meta?.service;
    if (service !== undefined) {
        span.setAttribute('log.service', service);
    }
}

function recordFailure(span: Span, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    span.recordException(err instanceof Error ? err : message);
    span.setStatus({ code: SpanStatusCode.ERROR, message });
}

export function createProcessor(deps: ProcessorDeps = {}): (job: ProcessorJob) => Promise<void> {
    const {
        minDelayMs = 1000,
        maxDelayMs = 5000,
        sleep = defaultSleep,
        random = () => Math.random(),
        write = (line: string) => {
            process.stdout.write(line);
        },
        getQueueDepth,
    } = deps;

    return (job) =>
        trace.getTracer('log-ingestion-service').startActiveSpan('log.process', async (span) => {
            const started = performance.now();
            const attributes = { 'log.level': job.data.level };
            try {
                describeJob(span, job);
                const queueDepth = startQueueDepthLookup(getQueueDepth);
                const delay = minDelayMs + random() * (maxDelayMs - minDelayMs);
                await sleep(delay);
                const depth = await queueDepth;
                if (depth !== undefined) {
                    span.setAttribute('queue.depth', depth);
                }
                write(JSON.stringify(job.data) + '\n');
            } catch (err) {
                recordFailure(span, err);
                jobsFailed.add(1, attributes);
                throw err;
            } finally {
                span.end();
                jobDuration.record((performance.now() - started) / 1000, attributes);
            }
        });
}
