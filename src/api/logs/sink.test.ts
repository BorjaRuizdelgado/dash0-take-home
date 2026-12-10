import { afterEach, describe, expect, it, vi } from 'vitest';
import { stdoutSink } from './sink';
import type { LogRecord } from '../../shared/logRecord';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('stdoutSink', () => {
    it('writes one JSON line per record', async () => {
        const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
        const records: LogRecord[] = [
            { timestamp: '2024-11-01T12:00:00Z', level: 'error', message: 'disk full', meta: { service: 'disk' } },
            { timestamp: '2024-11-01T12:00:01Z', level: 'info', message: 'ok' },
        ];

        await stdoutSink.push(records);

        expect(write).toHaveBeenCalledTimes(2);
        const lines = write.mock.calls.map((call) => String(call[0]));
        expect(lines.every((line) => line.endsWith('\n'))).toBe(true);
        expect(lines.map((line) => JSON.parse(line))).toEqual(records);
    });

    it('writes nothing for an empty push', async () => {
        const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

        await stdoutSink.push([]);

        expect(write).not.toHaveBeenCalled();
    });
});
