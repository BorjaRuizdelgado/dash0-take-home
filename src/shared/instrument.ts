// Side-effect module that starts OpenTelemetry. It MUST be the FIRST import of every entrypoint
// (src/api/index.ts, src/worker/index.ts): the instrumentations patch express, http and ioredis when they are
// loaded, so anything imported before this file would not be instrumented. Do not reorder imports.
import { startTelemetry } from './telemetry';

export const telemetry = startTelemetry();
