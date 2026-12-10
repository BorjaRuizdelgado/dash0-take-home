import type { LogRecord } from '../../shared/logRecord';

export interface LogSink {
    push(records: LogRecord[]): Promise<void>;
}

export const stdoutSink: LogSink = {
    async push(records) {
        for (const record of records) {
            process.stdout.write(JSON.stringify(record) + '\n');
        }
    },
};
