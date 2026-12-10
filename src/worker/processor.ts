import { type Span, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Job } from 'bullmq';
import type { LogRecord } from '../shared/logRecord';
import { jobDuration, jobsFailed, jobsInFlight, jobsProcessed, recordsFailed } from '../shared/metrics';

export interface ProcessorDeps {
    minDelayMs?: number;
    maxDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    write?: (line: string) => void;
    getQueueDepth?: () => Promise<number>;
    /** The worker's configured concurrency limit, recorded as `worker.concurrency`. */
    concurrency?: number;
    /** Probability (0–1) that an attempt fails on purpose. 0 disables it. */
    failureRate?: number;
}

type ProcessorJob = Pick<Job<LogRecord>, 'data' | 'attemptsMade' | 'opts'>;

export const UNKNOWN_SERVICE = 'unknown';

export class SimulatedFailureError extends Error {
    override name = 'SimulatedFailureError';
}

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
    span.setAttributes({
        'log.level': job.data.level,
        'log.service': job.data.meta?.service ?? UNKNOWN_SERVICE,
        'worker.retry_count': job.attemptsMade,
    });
}

// Throws after the delay and before the write, so a failed attempt never prints the record. random() is only called
// when a rate is set, so the default path draws one random number (the delay), as before.
function failOnPurpose(job: ProcessorJob, failureRate: number, random: () => number): void {
    if (job.data.meta?.simulateFailure === true) {
        throw new SimulatedFailureError('Simulated failure (meta.simulateFailure)');
    }
    if (failureRate > 0 && random() < failureRate) {
        throw new SimulatedFailureError(`Simulated failure (WORKER_FAILURE_RATE=${failureRate})`);
    }
}

// BullMQ retries while attemptsMade + 1 < opts.attempts. A job without attempts gets a single try.
function isFinalAttempt(job: ProcessorJob): boolean {
    return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

function recordFailure(span: Span, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    span.recordException(err instanceof Error ? err : message);
    span.setStatus({ code: SpanStatusCode.ERROR, message });
}

type Options = Required<Omit<ProcessorDeps, 'getQueueDepth' | 'concurrency'>> &
    Pick<ProcessorDeps, 'getQueueDepth' | 'concurrency'>;

// The work of one attempt: delay, optional simulated failure, then the STDOUT line.
async function processJob(span: Span, job: ProcessorJob, inFlight: number, opts: Options): Promise<void> {
    describeJob(span, job);
    span.setAttribute('worker.in_flight', inFlight);
    if (opts.concurrency !== undefined) {
        span.setAttribute('worker.concurrency', opts.concurrency);
    }
    const queueDepth = startQueueDepthLookup(opts.getQueueDepth);
    await opts.sleep(opts.minDelayMs + opts.random() * (opts.maxDelayMs - opts.minDelayMs));
    const depth = await queueDepth;
    if (depth !== undefined) {
        span.setAttribute('queue.depth', depth);
    }
    failOnPurpose(job, opts.failureRate, opts.random);
    opts.write(JSON.stringify(job.data) + '\n');
}

export function createProcessor(deps: ProcessorDeps = {}): (job: ProcessorJob) => Promise<void> {
    const opts: Options = {
        minDelayMs: 1000,
        maxDelayMs: 5000,
        sleep: defaultSleep,
        random: () => Math.random(),
        write: (line: string) => {
            process.stdout.write(line);
        },
        failureRate: 0,
        ...deps,
    };
    // Jobs running in this worker process. BullMQ caps it at the concurrency limit.
    let inFlight = 0;

    return (job) =>
        trace.getTracer('log-ingestion-service').startActiveSpan('log.process', async (span) => {
            const started = performance.now();
            const attributes = { 'log.level': job.data.level };
            inFlight += 1;
            jobsInFlight.add(1);
            try {
                await processJob(span, job, inFlight, opts);
                jobsProcessed.add(1, attributes);
            } catch (err) {
                recordFailure(span, err);
                jobsFailed.add(1, attributes);
                if (isFinalAttempt(job)) {
                    recordsFailed.add(1, attributes);
                }
                throw err;
            } finally {
                inFlight -= 1;
                jobsInFlight.add(-1);
                span.end();
                jobDuration.record((performance.now() - started) / 1000, attributes);
            }
        });
}
