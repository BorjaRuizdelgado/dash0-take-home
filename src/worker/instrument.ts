// Side-effect module that starts OpenTelemetry. It MUST be the FIRST import of src/worker/index.ts: the instrumentations
// patch http, express and ioredis when they load, so anything imported before this file would not be instrumented.
// Do not reorder imports.
// The worker records ioredis spans. The API does not (see src/api/instrument.ts).
import { startTelemetry } from '../shared/telemetry';

export const telemetry = startTelemetry(process.env, { redisSpans: true });
