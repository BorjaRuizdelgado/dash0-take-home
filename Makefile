# Single entry point for the log ingestion service. Run `make` or `make help` to list targets.
# The pnpm version is pinned by packageManager in package.json; run `corepack enable` so `pnpm` uses it.

PNPM ?= pnpm
N ?= 3
W ?= $(N)
SCENARIO ?=
REDIS_URL ?= redis://localhost:6379
# Pinned OpenTelemetry Collector image; keep in sync with docker-compose.yml.
OTELCOL_IMAGE ?= otel/opentelemetry-collector-contrib:0.116.1

.PHONY: help install dev start lint typecheck test test-integration check up down scale logs harness harness-ui redis worker otel-validate

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  %-14s %s\n", $$1, $$2}'

install: ## Install dependencies (frozen lockfile)
	$(PNPM) install --frozen-lockfile

dev: ## Run the service in watch mode on the host (port 3003; set REDIS_URL to enqueue instead of printing)
	$(PNPM) dev

start: ## Build and run the compiled service on the host (port 3003; set REDIS_URL to enqueue instead of printing)
	$(PNPM) build
	node dist/api/index.js

lint: ## Run ESLint over the project
	$(PNPM) lint

typecheck: ## Run TypeScript type checking
	$(PNPM) typecheck

test: ## Run the test suite once
	$(PNPM) test

test-integration: ## Run the suite against a throwaway Redis on localhost:6390 (container log-service-redis-test, removed on exit)
	@docker rm -f log-service-redis-test >/dev/null 2>&1; \
	trap 'docker rm -f log-service-redis-test >/dev/null 2>&1' EXIT; \
	docker run -d --name log-service-redis-test -p 6390:6379 redis:7-alpine >/dev/null || exit 1; \
	i=0; until docker exec log-service-redis-test redis-cli ping >/dev/null 2>&1; do \
		i=$$((i+1)); if [ $$i -ge 30 ]; then echo 'Redis on localhost:6390 did not answer PING' >&2; exit 1; fi; sleep 1; \
	done; \
	REDIS_URL=redis://localhost:6390 $(PNPM) test

check: lint typecheck test ## Run lint, typecheck and tests

up: ## Build and start api, worker, redis, otel-collector and nginx in the background (http://localhost:8080)
	docker compose up -d --build

down: ## Stop and remove the compose stack
	docker compose down

scale: ## Run N api and W worker replicas (default N=3, W=N, e.g. make scale N=5 W=2)
	docker compose up -d --scale api=$(N) --scale worker=$(W)

logs: ## Follow compose logs (Ctrl-C to stop)
	docker compose logs -f

harness: ## Run the request harness (BASE_URL, API_KEY, SCENARIO=<name>; defaults localhost:8080 and the dev key)
	$(PNPM) harness "$(SCENARIO)"

harness-ui: ## Serve the harness web UI on 127.0.0.1 (HARNESS_UI_PORT, default 4000; BASE_URL and API_KEY prefill the page)
	$(PNPM) harness:ui

redis: ## Run a throwaway Redis on localhost:6379 for host runs
	docker run --rm -d --name log-service-redis -p 6379:6379 redis:7-alpine

worker: ## Run the queue worker on the host (needs REDIS_URL, e.g. make redis first)
	REDIS_URL=$(REDIS_URL) $(PNPM) worker

otel-validate: ## Validate both collector configs (collector/local.yaml, collector/dash0.yaml) with docker
	docker run --rm -v $(CURDIR)/collector:/etc/otelcol:ro -e DASH0_ENDPOINT=example.invalid:4317 -e DASH0_AUTH_TOKEN=dummy $(OTELCOL_IMAGE) validate --config=/etc/otelcol/local.yaml
	docker run --rm -v $(CURDIR)/collector:/etc/otelcol:ro -e DASH0_ENDPOINT=example.invalid:4317 -e DASH0_AUTH_TOKEN=dummy $(OTELCOL_IMAGE) validate --config=/etc/otelcol/dash0.yaml
