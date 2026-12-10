# Known issues

- **Oversize body via nginx:** nginx's default 1 MB limit returns its own HTML 413 instead of the app's JSON 413.
- **Scaling burst:** right after `make scale`, nginx's 5s DNS cache (`valid=5s`) can send a burst to a single replica.
- **pnpm version:** the repo needs pnpm 9 but `packageManager` is not pinned, so a newer global pnpm may be picked up (use `PNPM="corepack pnpm@9"`).
- **Startup log line:** the JSON "Server started" line from PR 1 was never observed at runtime.
- **At-least-once delivery:** a record can print twice if a worker crashes mid-job, because the job is retried after the stalled-job check.
- **Redis is a single point of failure for ingestion:** when Redis is down, the API answers `503` and clients must retry. In queue mode the API will not start without Redis, and rate limiting fails open while Redis is down. There is no HA or persistence tuning.
- **Failed jobs are only kept in BullMQ's failed set:** there is no DLQ tooling or alerting.
- **`queue.depth` is reported by every API replica:** each replica reports the global waiting count, so aggregate it with `max`, not `sum`.
- **`docker_stats` needs the Docker socket:** the collector mounts `/var/run/docker.sock` for dev/demo only. Do not mount it in production.
- **Dash0 token must come from `.env`:** `DASH0_AUTH_TOKEN` is read from the untracked `.env`. Any token shared in chat, a ticket or a commit must be rotated in Dash0.
