import type { LogRecord } from './schema';

export interface LogSink {
    push(records: LogRecord[]): void;
}

export const stdoutSink: LogSink = {
    push(records) {
        for (const record of records) {
            process.stdout.write(JSON.stringify(record) + '\n');
        }
    },
};
