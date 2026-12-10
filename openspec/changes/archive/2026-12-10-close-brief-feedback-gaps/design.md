# Design

## Failure injection

Two triggers, both thrown after the processing delay and before the record is written, so a failed attempt never prints the record:

- `meta.simulateFailure: true` fails every attempt. It is deterministic, so a demo can show a record exhausting its 4 attempts and landing in the failed set.
- `WORKER_FAILURE_RATE` fails each attempt with that probability. With a rate like `0.3` most failed records succeed on a later attempt, so retries with `worker.retry_count > 0` show up.

`random()` is only consulted for the failure check when the rate is above 0, so the default path calls it exactly once (the delay), as before. An invalid rate (not a number in [0, 1]) stops the worker at startup, like a missing `REDIS_URL`.

## `log.service` default

`unknown` instead of omitting the attribute, so group-by queries have no empty bucket. This reverses the earlier "omit" choice; `meta` stays optional in the schema.

## Concurrency visibility

The processor keeps a per-process counter of running jobs. `worker.in_flight` is the count when the job starts (including itself), so it is at most `worker.concurrency`. The same change is mirrored in the `jobs.in_flight` up-down counter, which sums across workers.

## Retry count

The brief says "retried up to 3 times". BullMQ's `attempts` counts the first try, so `attempts: 3` gave only 2 retries. It is now `attempts: 4` (1 try plus 3 retries), and a record that always fails reaches `worker.retry_count=3`. The brief's wording is left as is: reading it as 3 or 4 attempts is a useful interview question.

## Out of scope

- Moving auth and rate limiting onto the `/logs/json` route so rejections carry that route. Rejections are counted by status code instead; this is documented.
