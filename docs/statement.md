# Node.js - take home assignment

## Background
You're building a core piece of an observability platform: a **log ingestion service**. 
Clients (agents running on customer infrastructure) ship batches of structured log entries to your service over HTTP. 
Your service must authenticate those clients, buffer incoming logs asynchronously, and process them reliably — 
all while being designed with scale in mind.

## Requirements

### Auth & Security

* Clients authenticate using an API key passed as a Bearer token.
  * API keys can be stored in memory for this exercise, but design your code to allow swapping in a persistent store later.
* Implement a simple rate limiter per API key (e.g. max 10 requests/second). 
  * An in-memory implementation is fine

### Log Ingestion Endpoint

* `POST /logs/json` - Accepts a batch of log entries as a JSON array of objects and each object is a log record.
* Validate the payload
  * `timestamp`, `level` and `message` are required. `meta` is optional, and so is `meta.service`.
  * Validation is all or nothing: if any entry in a batch is invalid, reject the whole batch with `400` and report each invalid entry by its index and the reason. Accept nothing from that batch.
* Push them onto an internal queue

#### Example payload
```json
[
    {
      "timestamp": "2024-11-01T12:00:00Z",
      "level": "error",
      "message": "Disk usage above 90%",
      "meta": { "host": "prod-server-1", "service": "disk-monitor" }
    }
]
```

### Log Processing
* A background worker drains the queue and "processes" each log entry
  * They should be logged to STDOUT
  * Simulate a processing delay per log entry to mimic real-world conditions
* The worker should process entries concurrently, but with a configurable concurrency limit (e.g. max 5 at a time).
* If a log entry fails processing, it should be retried up to 3 times
* Provide a way to make processing fail on purpose, so retries and failures can be demonstrated. For example, fail every attempt for an entry with `"meta": { "simulateFailure": true }`, or fail a configurable share of attempts (e.g. an environment variable with a rate from 0 to 1).

### Observability
* Instrument the service using the OpenTelemetry Node.js SDK (@opentelemetry/sdk-node)
* Propagate trace context across the queue, so the worker's spans join the trace of the API request that enqueued the entry.
* Create a child span for each log entry when it is picked up and processed by the worker.
* Add relevant span attributes: log.level, log.service (from meta.service, or `unknown` when it is missing), queue.depth, worker.retry_count, and worker.concurrency (the configured limit) or the number of entries in flight.
* Mark spans as error when processing fails, and record the exception.
* Emit OpenTelemetry metrics as well as traces: at least a gauge for queue depth and counters for entries processed and entries failed.
* Use Dash0 as Backend for OpenTelemetry traces. You can sign up for a free account at https://dash0.com and get your API key to configure the OpenTelemetry exporter.
