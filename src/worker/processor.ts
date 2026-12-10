import type { Job } from 'bullmq';
import type { LogRecord } from '../shared/logRecord';

export interface ProcessorDeps {
    minDelayMs?: number;
    maxDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    write?: (line: string) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createProcessor(deps: ProcessorDeps = {}): (job: Pick<Job<LogRecord>, 'data'>) => Promise<void> {
    const {
        minDelayMs = 1000,
        maxDelayMs = 5000,
        sleep = defaultSleep,
        random = () => Math.random(),
        write = (line: string) => {
            process.stdout.write(line);
        },
    } = deps;

    return async (job) => {
        const delay = minDelayMs + random() * (maxDelayMs - minDelayMs);
        await sleep(delay);
        write(JSON.stringify(job.data) + '\n');
    };
}
