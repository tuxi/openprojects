# OpenProjects

> **objc.com**
> 创造，从探索开始。 ／ Creation begins with exploration.

面向 AI 时代软件创造者的项目探索平台。

---

## 这是什么

在 objc.com，创造者可以展示真实的软件成果，探索者可以观察、比较和体验项目，为下一次原创或改造找到具体参照。源码、试玩和商业授权是平台支持继续创造的不同方式。

- 允许完整商业项目，也允许半个模块的示例工程；
- 允许在最新 Xcode 上跑通的项目，也允许十年前跑不动、需要迁移的老项目；
- **不按「类型」分类项目**：免费源码、付费源码、开源外链、试玩、商业授权是五种可以**同时存在**的能力，一个项目可以只有其中一种，也可以逐步长出新的；
- **不允许的是不诚实**：描述、版本环境、验证状态、已知问题必须可核对。

长期方向见[产品愿景](docs/PRODUCT_VISION.md)。项目如何呈现真实成果、完成度与授权条件，见[项目发布与真实性规范](docs/PROJECT_STANDARD.md)。

---

## 命名与品牌

| 项 | 取值 |
|----|------|
| 内部项目名 | **OpenProjects** |
| 对外品牌 | **objc.com** |
| 官方域名 | objc.com |
| 英文定位 | A project exploration platform for software creators in the AI era. |
| 中文定位 | 面向 AI 时代软件创造者的项目探索平台。 |
| 品牌宣传 | Explore software. Create with AI. |
| 中文首页主标题 | 创造，从探索开始。 |
| 英文首页主标题 | Creation begins with exploration. |
| 中文首页副标题 | 发现真实的软件成果，探索新的可能，创造属于自己的软件。 |
| 英文首页副标题 | Discover real software projects, explore new possibilities, and build something of your own. |
| 英文辅助宣传语 | Don't start from scratch. |
| 中文辅助宣传语 | 不必从零开始。 |
| 前端工程 | `objc-web` |
| 后端工程 | `objc-server` |
| 管理后台 | `objc-admin` |

不使用「码集」「源码商城」等中文品牌名。`OpenProjects` 仅用于内部立项、仓库与文档，对外统一呈现 `objc.com`。

---

## 仓库结构（Monorepo，三端独立开发与部署）

```
OpenProjects/
├── objc-web/               # Next.js + TypeScript
├── objc-server/            # Go + PostgreSQL（模块化单体）
├── objc-admin/             # React + Vite + Ant Design
├── packages/api-client/    # 由 contracts/openapi.yaml 生成，Web/Admin 共用
├── contracts/openapi.yaml  # API 契约（唯一事实源）
├── deploy/                 # docker-compose + nginx
├── docs/                   # 规范文档
├── AGENTS.md
└── README.md
```

> 目录名与工程名一致，不设 `web/`、`server/` 这类短名。跨端改动时用 `objc-web` / `objc-server` 指代，避免「web 端」指代不清。

技术选型基线：

| 领域 | 选型 |
|------|------|
| Web | Next.js + TypeScript + Tailwind CSS + shadcn/ui |
| Admin | React + Vite + Ant Design |
| Server | Go（模块化单体；P0 只有 `cmd/server`，异步任务 P1 再加 `cmd/worker`） |
| 数据库 | PostgreSQL 15+ |
| 数据访问 | pgx（查询稳定后再接 sqlc；当前 repo 层为参数化手写 SQL，禁止拼接） |
| 迁移 | Goose（单向，不回改历史） |
| API | REST + OpenAPI |
| 存储 | S3 兼容对象存储 |
| 部署 | Docker Compose + Nginx |

P0 明确不引入：Kubernetes、Kafka、Elasticsearch、微服务拆分。

---

## 文档索引

[产品愿景](docs/PRODUCT_VISION.md) 指导长期产品方向，[PRD](docs/PRD.md) 定义阶段性需求和验收，[PROJECT_STANDARD](docs/PROJECT_STANDARD.md) 负责项目真实性、资料与发布标准。本 README 提供项目介绍、工程入口和文档索引。

| 文档 | 内容 | 状态 |
|------|------|------|
| [`docs/PRODUCT_VISION.md`](docs/PRODUCT_VISION.md) | 产品愿景、正式定位与长期原则 | 已评审确认 |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | 核心数据模型、解耦形态、多语言、DDL、不可变约束（DB-01~24） | v0.3 待评审 |
| [`docs/PROJECT_STANDARD.md`](docs/PROJECT_STANDARD.md) | 发布与真实性规范、条件必填、验证三维度、PS-1xx~7xx | v0.2 待评审 |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 三端架构、模块边界、P0 范围与扩展点、部署 | v0.1 |
| [`docs/PRD.md`](docs/PRD.md) | 阶段性产品需求、P0 验收及 Public Beta 探索验证 | v0.2 |
| [`docs/LEGAL.md`](docs/LEGAL.md) | 授权、退款、责任、备案与支付合规（待法务确认） | v0.1 |
| [`docs/SQLC_MIGRATION.md`](docs/SQLC_MIGRATION.md) | 手写 SQL → sqlc 分阶段迁移计划与冻结规则 | v0.1 |
| [`PUBLIC_BETA_CHECKLIST.md`](PUBLIC_BETA_CHECKLIST.md) | Public Beta 上线验收清单（部署/安全/备份/合规） | 持续更新 |
| [`docs/PROJECT_PUBLISH_RUNBOOK.md`](docs/PROJECT_PUBLISH_RUNBOOK.md) | 真实项目整理、Admin 发布与前台验收 | 运营手册 |
| [`docs/UI_REVIEW.md`](docs/UI_REVIEW.md) | 基于真实项目的 UI/UX 评审记录 | v0.1 |
| `docs/ROADMAP.md` | 版本规划 | 待编写 |

---

## 开发顺序（不做瀑布，先跑通一条垂直切片）

1. 数据模型 + 发布规范（v0.2 评审中）
2. 架构与 PRD（`ARCHITECTURE.md` / `PRD.md`）
3. API 契约 → `api-client` 生成
4. `objc-server` 基础能力：数据库、认证、项目/版本/产物、对象存储、发布校验
5. `objc-admin` 分步项目编辑器（发布流程的落点）
6. `objc-web` 项目发现与详情
7. **垂直切片验收**：创建项目 → 上传展示资料 → 创建版本 → 上传文件 → 填写技术规格 → 发布 → Web 发现与详情 → 免费领取 → Library → 签名下载
8. 付费链路（订单、支付、授权、退款与对账）
9. 构建机与社区生态

第 7 步要验证的是「一个软件项目如何被清晰、真实、完整地展示、发现和获取」，不是「如何建一个大型电商平台」。这一步不通，说明数据模型错了；此时回头改比上线后改便宜一个数量级。

第 7 步已完成初步功能验收。当前里程碑调整为 **Public Beta**：先做工程化收口、Admin 运营闭环、真实项目内容与体验评审；支付、订单、自动构建机、第三方卖家与复杂 RBAC 留到 P1。

---

## 快速开始（本地）

```bash
cp .env.example .env

# 1. 依赖：PostgreSQL + MinIO（服务端启动时自动建桶并开启版本控制）
make db-up

# 2. 服务端（启动即自动迁移，:8080）
make dev-server

# 3. 依次另开终端
make dev-web      # http://localhost:3000
make dev-admin    # http://localhost:5173
```

管理端首账号由环境变量引导：`admin@objc.local` / `admin12345`（`.env` 可改）。
迁移与种子在服务端启动时自动执行，无需单独跑工具。

> 若 MinIO 未启动，服务端仍可运行，但 `POST /api/v1/downloads` 会返回 `503 STORAGE_UNAVAILABLE`。
> 某些网络环境无法拉取 `minio/minio`，可在 `.env` 里设 `MINIO_IMAGE=bitnamilegacy/minio:latest`（本次验证即使用该镜像）。

### 测试与验收

测试库是独立的 `objc_test` 实例，端口 `55432`；测试 MinIO 端口 `59000`。**不要**把 `TEST_DATABASE_URL` 指向开发库 `objc`：e2e 的 `reset()` 会 `TRUNCATE`，代码会在数据库名不以 `_test` 结尾时直接拒绝执行。

```bash
# 1. 启动独立测试基础设施（无持久卷）
make test-infra-up

# 2. 单元测试 + 真实 PostgreSQL/MinIO 集成测试
make test

# 只跑其中一类
make test-unit
make test-e2e

# 3. 一条命令跑完整个垂直切片（建项目→传图→建版本→传源码→配 Offer→发布→领取→真实下载比对哈希）
API=http://127.0.0.1:8080 bash scripts/e2e.sh
```

`make test` 不会在缺少 `TEST_DATABASE_URL` / `TEST_S3_ENDPOINT` 时静默跳过：`TestMain` 直接失败，`make` 以非 0 退出。

20 项 Go e2e 覆盖：免费/付费隔离、同 Offer 分版本、幂等领取与撤销重授、`include_future` 扇出与并发、清单快照不可追溯、封存不可变、暂存文件篡改、下架/禁下载/紧急封禁、未授权签名、发布校验、**草稿预览 token 与媒体 token**、多形态筛选与派生展示型、验证等级（作者 L1 / 平台 L2/L3）、显式语言回退、付费/试玩/外链不可走免费领取、销售状态与下架独立、授权条款摘要可见、已发布编辑走草稿、草稿产物删除。

### 浏览器端到端验收

```bash
# 首次：安装 Playwright 依赖
npm ci
npx playwright install chromium        # 或使用本机 Chrome：PW_CHANNEL=chrome

# 一条命令启动独立测试栈、Web/Admin，并跑核心链路
PW_CHANNEL=chrome make browser-e2e
```

覆盖：Admin 登录 → 建项目 → 分类/技术属性 → 上传真实媒体 → 创建 Release → 上传源码 → 配置 Offer/授权/交付清单 → 草稿预览 → 发布校验 → 发布 → Web 搜索 → 用户注册 → 领取 → Library → 下载并比对 SHA256。

`scripts/browser-e2e.sh` 使用独立 `objc_test` 与独立 MinIO，结束后自动清理进程、临时 `.env.local` 和测试基础设施；不会触碰持久开发库。已 Web 构建过时可加 `SKIP_WEB_BUILD=1` 复用产物。

### 持久开发/运营数据

- `make db-up` 启动持久开发 PostgreSQL/MinIO；若本机 5432 被占用，用 `POSTGRES_PORT=55433 make db-up`。
- 测试库是独立实例 `objc_test`（55432），与开发库（默认 5432/55433）物理隔离；`make test` 不会触碰开发库。
- ClientToolProtocol 已恢复到开发库并发布，slug `client-tool-protocol`；`scripts/import-real-project.py` 仅作为开发辅助。

---

## 当前状态

| 层 | 状态 |
|----|------|
| 规范文档 | DATA_MODEL v0.3 · PROJECT_STANDARD v0.2 · ARCHITECTURE / PRD / LEGAL v0.1（待评审） |
| 契约 | `contracts/openapi.yaml` 42 个 path、47 个 operation、51 个 schema，已通过 YAML 校验并生成 TS 类型 |
| `objc-server` | 可运行：迁移、认证、发现/筛选、详情、领取（清单快照+幂等）、Library、签名下载、PATCH 编辑、版本发布、两阶段上传、Offer/交付清单、发布校验、项目封禁、草稿预览 token、媒体 token、显式语言回退、已发布编辑草稿覆盖层、草稿产物删除 |
| `objc-web` | 可运行：发现页（真实封面/截图）、详情（三维验证）、注册登录、领取、Library、真实下载 |
| `objc-admin` | 可运行：登录、项目列表、9 步渐进式编辑器（分类/内容/媒体/版本+产物/Offer+清单/授权条款/检查/发布）、版本编辑、产物删除、停售/下架/禁止下载、未保存提示 |
| `packages/api-client` | 已由契约生成 `schema.d.ts`，Web/Admin 已通过 `@objc/api-client` 接入类型；`make api-check` 校验生成物 |

**已实现（可验收）**：Admin 建项目 → 填内容/属性/分类 → 传媒体（可改用途/图注/排序）→ 建版本（版本级技术规格）→ 传源码（两阶段校验）→ 作者验证记录 → 配 Offer/授权/交付清单（可编辑）→ 校验 → **预览（复用 Web 详情页，token 保护）** → 发布 → Web 发现/详情 → 登录领取 → Library → 真实签名下载。

**真实项目验收**：`scripts/import-real-project.py` 把 ClientToolProtocol（真实 Swift 包）导入并发布；下载后的源码包 sha256 与上传一致，解压后 `swift build` 通过。

**预览的访问控制**：`POST /admin/api/projects/{id}/preview-token` 发 30 分钟 token，Web 端 `/[locale]/preview/{token}` 渲染草稿（`noindex`），未持 token 访问公开详情仍 404；草稿媒体只在带 `?pv=token` 时可读。

**工程化基线**
- `make test` = `test-unit` + `test-e2e`，任何一项失败都会让命令非 0 退出。
- 集成测试只允许连接数据库名以 `_test` 结尾的实例；`reset()` 在 `TRUNCATE` 前再次校验。
- GitHub Actions 覆盖 Go 单测/集成、`go vet`、Web/Admin lint + `tsc --noEmit` + 构建、OpenAPI 生成物一致性，以及 Playwright 核心链路（内置 Chromium）。
- `make api-check` 同时校验：`schema.d.ts` 可重复生成、Go 47 个路由与 OpenAPI 完全对应。
- Web/Admin 不再手写 API DTO；类型统一来自 `packages/api-client`。

**已知偏差（刻意，不是遗漏）**
1. sqlc 已用于项目发现的搜索分页和摘要查询。其他查询按计划分批迁移，详见 [`docs/SQLC_MIGRATION.md`](docs/SQLC_MIGRATION.md)；Public Beta 前不全量重写，P1 前完成分模块迁移。
2. 授权条款在线编辑未做（条款不可变，P0 只读选择预置模板）；分类选择、保存、预览、发布已可用。预览为 Web 详情页同源渲染（`noindex` + 30 分钟 token）。
3. 并发扇出上限：单次发布同步写权益快照，超过 1 万条需改异步（DATA_MODEL 8.10.1 已写明边界）。

任何代码提交前，请先读 `AGENTS.md`。
