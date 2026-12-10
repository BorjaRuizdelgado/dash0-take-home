# Single entry point for the log ingestion service. Run `make` or `make help` to list targets.
# Override the package manager if needed, e.g. `make check PNPM="corepack pnpm@9"`.

PNPM ?= pnpm
N ?= 3
SCENARIO ?=

.PHONY: help install dev start lint typecheck test check up down scale logs harness

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  %-12s %s\n", $$1, $$2}'

install: ## Install dependencies (frozen lockfile)
	$(PNPM) install --frozen-lockfile

dev: ## Run the service in watch mode on the host (port 3003)
	$(PNPM) dev

start: ## Build and run the compiled service on the host (port 3003)
	$(PNPM) build
	node dist/index.js

lint: ## Run ESLint over the project
	$(PNPM) lint

typecheck: ## Run TypeScript type checking
	$(PNPM) typecheck

test: ## Run the test suite once
	$(PNPM) test

check: lint typecheck test ## Run lint, typecheck and tests

up: ## Build and start api + nginx in the background (http://localhost:8080)
	docker compose up -d --build

down: ## Stop and remove the compose stack
	docker compose down

scale: ## Run N api replicas behind nginx (default N=3, e.g. make scale N=5)
	docker compose up -d --scale api=$(N)

logs: ## Follow compose logs (Ctrl-C to stop)
	docker compose logs -f

harness: ## Run the request harness (BASE_URL, API_KEY, SCENARIO=<name>; defaults localhost:8080 and the dev key)
	$(PNPM) harness "$(SCENARIO)"
