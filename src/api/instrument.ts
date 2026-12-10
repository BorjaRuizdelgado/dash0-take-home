// Side-effect module that starts OpenTelemetry. It MUST be the FIRST import of src/api/index.ts: the instrumentations
// patch express and http when they load, so anything imported before this file would not be instrumented. Do not
// reorder imports.
// ioredis spans are off here on purpose. Each record in a batch becomes a pipelined EVALSHA or depth check, so a batch
// of N records would add about N ioredis spans to the request's trace and flood the span buffer. The worker records them.
import { startTelemetry } from '../shared/telemetry';

export const telemetry = startTelemetry(process.env, { redisSpans: false });
