# Known issues

- **Scaling burst:** right after `make scale`, nginx's 5s DNS cache (`valid=5s`) can send a burst to a single replica.
- **At-least-once delivery:** a record can print twice if a worker crashes mid-job, because the job is retried after the stalled-job check.
- **Partial enqueue on failure:** BullMQ's `addBulk` sends the jobs through a Redis pipeline, not a transaction (MULTI). If Redis fails or a command times out part-way, some records may already be queued when the API answers `503`. Those records are processed; a client that retries the whole batch causes them to be processed twice. No idempotency key is offered, because BullMQ only dedupes while a job exists and completed jobs are removed.
- **Redis is a single point of failure for ingestion:** when Redis is down, the API answers `503` and clients must retry. A Redis that is connected but does not answer also gives a JSON `503` within about 2–4 s (each command times out after 2 s), instead of hanging until nginx's `504`. In queue mode the API will not start without Redis, and rate limiting fails open while Redis is down. There is no HA or persistence tuning.
- **Queue-full check can overshoot `MAX_QUEUE_DEPTH`:** the API reads the waiting count and then enqueues in a separate step, so concurrent requests across replicas can all pass the check at once. The overshoot is at most roughly replicas × concurrent requests × `MAX_BATCH_SIZE` records. The limit bounds memory; it is not an exact cap.
- **Failed jobs are only kept in BullMQ's failed set:** there is no DLQ tooling or alerting.
- **`queue.depth` is reported by every API replica:** each replica reports the global waiting count, so aggregate it with `max`, not `sum`.
- **`docker_stats` needs the Docker socket:** the collector mounts `/var/run/docker.sock` for dev/demo only. Do not mount it in production.
- **Dash0 token must come from `.env`:** `DASH0_AUTH_TOKEN` is read from the untracked `.env`. Any token shared in chat, a ticket or a commit must be rotated in Dash0.
