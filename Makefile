SHELL := /bin/bash

.PHONY: help db-up db-down up down dev-server dev-web dev-admin build test api-types psql fmt lint

help:
	@echo "openprojects / objc.com — P0"
	@echo ""
	@echo "  make db-up       启动本地 PostgreSQL + MinIO（docker compose）"
	@echo "  make db-down     停止并删除容器（保留卷）"
	@echo "  make dev-server  启动 Go 服务（:8080，自动迁移）"
	@echo "  make dev-web     启动 Web（:3000）"
	@echo "  make dev-admin   启动 Admin（:5173）"
	@echo "  make up          整套 docker compose 起（含三端构建）"
	@echo "  make build       编译三端"
	@echo "  make test        go test ./..."
	@echo "  make api-types   从 contracts/openapi.yaml 重新生成 TS 类型"
	@echo "  make psql        进入数据库"
	@echo ""
	@echo "首次运行顺序：cp .env.example .env && make db-up && make dev-server"

db-up:
	docker compose -f deploy/docker-compose.yml up -d postgres minio minio-init

db-down:
	docker compose -f deploy/docker-compose.yml down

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

test:
	cd objc-server && go test ./...

api-types:
	cd packages/api-client && npx --yes openapi-typescript ../../contracts/openapi.yaml -o src/schema.d.ts

psql:
	docker exec -it objc-pg-test psql -U objc -d objc || \
	docker compose -f deploy/docker-compose.yml exec postgres psql -U objc -d objc

fmt:
	cd objc-server && gofmt -w .

lint:
	cd objc-server && go vet ./...
