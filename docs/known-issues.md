# Known issues

- **Oversize body via nginx:** nginx's default 1 MB limit returns its own HTML 413 instead of the app's JSON 413.
- **Scaling burst:** right after `make scale`, nginx's 5s DNS cache (`valid=5s`) can send a burst to a single replica.
- **Rate limit is per replica:** the limiter is in memory, so with `make scale N=3` a key can send up to N× the configured limit through nginx. Hashing the upstream on `Authorization` (`hash $http_authorization consistent` with `server api:3003 resolve`) was tried on nginx 1.27.5: with `resolve` requests still rotate across replicas (a static peer list does stick). A shared store (e.g. Redis) or a static, regenerated peer list would fix it.
- **pnpm version:** the repo needs pnpm 9 but `packageManager` is not pinned, so a newer global pnpm may be picked up (use `PNPM="corepack pnpm@9"`).
- **Startup log line:** the JSON "Server started" line from PR 1 was never observed at runtime.
- **Harness burst under scale:** with `make scale N=3`, the `rate limit burst` scenario fails (expects 429, gets 202) because the limit is per replica and nginx does not pin a key to one replica.
- **At-least-once delivery:** a record can print twice if a worker crashes mid-job, because the job is retried after the stalled-job check.
- **Redis is a single point of failure for ingestion:** when Redis is down, the API answers `503` and clients must retry. There is no HA or persistence tuning.
- **No tracing or metrics yet:** OpenTelemetry and Dash0 spans are the next layer.
- **Failed jobs are only kept in BullMQ's failed set:** there is no DLQ tooling or alerting.
