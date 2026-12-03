SHELL := /bin/bash

# 测试库必须独立于开发库；默认值只指向本地 test compose。
TEST_DATABASE_URL ?= postgres://objc:objc@127.0.0.1:55432/objc_test?sslmode=disable
TEST_S3_ENDPOINT ?= 127.0.0.1:59000
TEST_S3_KEY ?= minioadmin
TEST_S3_SECRET ?= minioadmin
TEST_S3_BUCKET ?= objc-test

.PHONY: help db-up db-down test-infra-up test-infra-down up down dev-server dev-web dev-admin build test test-unit test-e2e browser-e2e api-types api-check psql fmt lint lint-web lint-admin typecheck-web typecheck-admin check prod-up prod-down prod-logs backup

help:
	@echo "openprojects / objc.com — P0"
	@echo ""
	@echo "  make db-up           启动本地 PostgreSQL + MinIO（docker compose）"
	@echo "  make db-down         停止并删除容器（保留卷）"
	@echo "  make test-infra-up   启动独立测试 PostgreSQL + MinIO（objc_test）"
	@echo "  make test-infra-down 停止并删除测试基础设施与数据"
	@echo "  make dev-server      启动 Go 服务（:8080，自动迁移）"
	@echo "  make dev-web         启动 Web（:3000）"
	@echo "  make dev-admin       启动 Admin（:5173）"
	@echo "  make up              整套 docker compose 起（含三端构建）"
	@echo "  make build           编译三端"
	@echo "  make test            单元测试 + 真实 PostgreSQL/MinIO 集成测试"
	@echo "  make test-unit       只跑单元测试（不触碰数据库）"
	@echo "  make test-e2e        只跑集成测试（要求 test-infra-up）"
	@echo "  make browser-e2e     Playwright 跨端核心链路（真实浏览器）"
	@echo "  make api-types       从 contracts/openapi.yaml 重新生成 TS 类型"
	@echo "  make api-check       校验生成物与 OpenAPI 契约一致"
	@echo "  make check           lint + 契约检查 + 全部测试"
	@echo "  make psql            进入开发数据库"
	@echo ""
	@echo "首次运行顺序：cp .env.example .env && make db-up && make dev-server"
	@echo "集成测试顺序：make test-infra-up && make test"
	@echo ""
	@echo "生产/预发（在服务器上，先 cp deploy/.env.prod.example deploy/.env.prod）："
	@echo "  make prod-up         构建+启动生产编排（deploy/docker-compose.prod.yml）"
	@echo "  make prod-down       停止生产编排（保留数据卷）"
	@echo "  make prod-logs       跟踪生产日志"
	@echo "  make backup          每日备份（PostgreSQL + 对象存储）"

db-up:
	docker compose -f deploy/docker-compose.yml up -d postgres minio

db-down:
	docker compose -f deploy/docker-compose.yml down

test-infra-up:
	docker compose -f deploy/docker-compose.test.yml up -d --wait

test-infra-down:
	docker compose -f deploy/docker-compose.test.yml down -v --remove-orphans

up:
	docker compose -f deploy/docker-compose.yml up -d --build

down:
	docker compose -f deploy/docker-compose.yml down

dev-server:
	cd objc-server && go run ./cmd/server

dev-web:
	cd objc-web && npm run dev

dev-admin:
	cd objc-admin && npm run dev

build:
	cd objc-server && go build ./...
	cd objc-web && npm run build
	cd objc-admin && npm run build

# 默认跑全部：任何一项失败都会让 make 以非 0 退出。
test: test-unit test-e2e

test-unit:
	cd objc-server && go test -count=1 $$(go list ./... | grep -v '/internal/e2e')

# 集成测试要求真实 PostgreSQL 与 MinIO；缺环境变量时 TestMain 直接失败，不静默 skip。
test-e2e:
	cd objc-server && \
	  TEST_DATABASE_URL='$(TEST_DATABASE_URL)' \
	  TEST_S3_ENDPOINT='$(TEST_S3_ENDPOINT)' \
	  TEST_S3_KEY='$(TEST_S3_KEY)' \
	  TEST_S3_SECRET='$(TEST_S3_SECRET)' \
	  TEST_S3_BUCKET='$(TEST_S3_BUCKET)' \
	  go test -count=1 ./internal/e2e/ -v

browser-e2e:
	./scripts/browser-e2e.sh

api-types:
	cd packages/api-client && npx --yes openapi-typescript@7.13.0 ../../contracts/openapi.yaml -o src/schema.d.ts

api-check:
	./scripts/check-api.sh

psql:
	docker exec -it objc-pg-test psql -U objc -d objc || \
	docker compose -f deploy/docker-compose.yml exec postgres psql -U objc -d objc

fmt:
	cd objc-server && gofmt -w .

lint:
	cd objc-server && go vet ./...

lint-web:
	cd objc-web && npm run lint

lint-admin:
	cd objc-admin && npm run lint

typecheck-web:
	cd objc-web && npm run typecheck

typecheck-admin:
	cd objc-admin && npm run typecheck

check: lint lint-web lint-admin typecheck-web typecheck-admin api-check test

# ── 生产/预发（在服务器上执行；.env.prod 不入库）────────────────
PROD_ENV := --env-file deploy/.env.prod

prod-up:
	docker compose -f deploy/docker-compose.prod.yml $(PROD_ENV) up -d --build

prod-down:
	docker compose -f deploy/docker-compose.prod.yml $(PROD_ENV) down

prod-logs:
	docker compose -f deploy/docker-compose.prod.yml $(PROD_ENV) logs -f --tail=100

backup:
	./scripts/backup.sh

# sqlc v1.29.0 is a build-time tool; runtime uses the checked-in pgx queries.
SQLC ?= sqlc

.PHONY: sqlc-gen
sqlc-gen:
	cd objc-server && $(SQLC) generate

BETA_ENV ?= /etc/objc/production.env
BETA_COMPOSE = docker compose --project-name objc-production --env-file "$(BETA_ENV)" -f deploy/docker-compose.beta.yml

.PHONY: beta-config beta-up beta-status beta-backup
beta-config:
	$(BETA_COMPOSE) config --quiet

beta-up:
	$(BETA_COMPOSE) up -d --no-build --wait

beta-status:
	$(BETA_COMPOSE) ps

beta-backup:
	./scripts/backup-beta.sh

.PHONY: beta-alert-test
beta-alert-test:
	./scripts/beta-alert.sh test
