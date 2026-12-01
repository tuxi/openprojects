# ARCHITECTURE.md — OpenProjects 系统架构

| 项目 | 内容 |
|------|------|
| 文档版本 | v0.1 |
| 对应数据模型 | DATA_MODEL v0.3 |
| 对应产品规范 | PROJECT_STANDARD v0.2 |
| 日期 | 2026-11-29 |
| 作者 | 栈师（全栈工程） |
| 状态 | 待评审 |

> 本文只描述**准备实现的架构**，不描述「将来可能实现的一切」。P0 范围之外的内容一律标注为扩展点并给出触发条件。判断标准：一个模块如果 P0 不写代码，就不在 P0 的目录里占位。**

---

## 一、目标与约束

### 1.1 业务目标（决定架构形状的三件事）

1. **一个项目要被真实、完整地展示**：多语言、多形态（源码/产物/试玩/仓库/授权）、版本级技术规格、多维验证事实。
2. **一个项目要被获取**：免费领取 → 权益 → 签名下载，全链路可追溯；付费是后续叠加，不是重构。
3. **内容必须可审计**：谁在什么时候改了状态、上传了什么、下了什么，事后能复盘。

### 1.2 约束

| 约束 | 影响 |
|------|------|
| 单人 + AI 辅助开发 | 拒绝分布式、拒绝多服务、拒绝自研基础设施 |
| 单机可跑通 | 开发机（macOS）与生产机（Linux 单台）行为必须一致 |
| P0 不做支付 | 但 `entitlements` 必须能容纳付费来源（`source='purchase'`），避免 P1 重建 |
| P0 不执行用户代码 | 上传的日志/截图只存储不解析；构建机 P2 |
| 国际化从第一天开始 | locale 是 URL 的一部分，不做事后补丁 |
| 3 端共用一个契约 | OpenAPI 先行，生成 TS client，禁止手写 DTO |

### 1.3 容量假设（P0）

| 项 | 假设 | 依据 |
|----|------|------|
| 项目数 | < 500 | 自营期人工录入 |
| 注册用户 | < 20,000 | 冷启动 |
| 日活 | < 2,000 | — |
| 单项目产物 | ≤ 2GB，平均 200MB | 源码包为主 |
| 存储总量 | < 200GB | 500 项目 × 平均 5 版本 × 80MB |
| 峰值 QPS | < 50 | 无秒杀、无活动 |

> 这个量级下，**单机 PostgreSQL + 单进程 Go + 本地对象存储完全够用**。任何「为高并发做准备」的设计在此阶段都是负债。

---

## 二、总体拓扑

```mermaid
flowchart LR
    U[浏览器] -->|HTTPS| N[Nginx<br/>TLS / 静态 / 反代]
    N -->|/| W[objc-web<br/>Next.js SSR]
    N -->|/admin| A[objc-admin<br/>Vite 静态包]
    N -->|/api/v1, /admin/api| S[objc-server<br/>Go 单进程]
    W -->|服务端直连 / 内部 API| S
    S -->|pgx| P[(PostgreSQL 15)]
    S -->|S3 API| O[(对象存储<br/>MinIO / S3)]
    N -->|预签名 URL 直传/直下| O
```

关键决策：

- **上传/下载不走 Go 进程转发**。预签名 URL 让浏览器直接与对象存储交互，Go 只签发凭证与记账。2GB 文件走应用层转发会拖垮单机。
- **Web 的 SSR 直接调 Server 内部 API**（同机 `127.0.0.1`），不经过 Nginx 再绕一圈，减少一跳。
- **Admin 是纯静态包**，由 Nginx 托管，走 `/admin/api` 前缀与前台 API 隔离。

---

## 三、三端职责边界

| 端 | 负责 | **不负责** |
|----|------|-----------|
| `objc-web` | 发现、筛选、详情、领取、Library、下载入口；SEO；多语言渲染 | 业务规则判定、权限判定、价格计算 |
| `objc-admin` | 分步编辑器、上传、预览、审核操作、状态切换、审计查看 | 校验规则实现、强制发布、直接改验证等级 |
| `objc-server` | 一切业务规则、权限、状态机、校验、签名、记账 | 页面渲染、UI 文案排版 |

一句话：**前端只决定「怎么显示」，服务端只决定「能不能」**。凡是「前端判断后就不请求」的逻辑，服务端必须再判一次。

---

## 四、Server：模块化单体

### 4.1 目录结构（P0 实际）

```
objc-server/
├── cmd/
│   └── server/
│       └── main.go              # 装配：config → db → storage → modules → http
├── internal/
│   ├── config/                  # 环境变量解析与校验（启动即失败优于运行中出错）
│   ├── platform/
│   │   ├── db/                  # pgx pool、事务助手、错误映射
│   │   ├── storage/             # S3 客户端：presign / head / copy / delete
│   │   ├── i18n/                # locale 解析、fallback、翻译装载
│   │   ├── httpx/               # 响应封装、错误码、request id、中间件
│   │   └── audit/               # 审计写入（供各模块调用）
│   ├── identity/                # users / admin_users / session
│   ├── taxonomy/                # categories / tags / aliases
│   ├── project/                 # projects / translations / forms / tags / media
│   ├── release/                 # releases / artifacts
│   ├── verification/            # verifications（P0 仅 author_attest）
│   ├── license/                 # licenses / license_versions
│   ├── offer/                   # offers / offer_prices
│   ├── entitlement/             # entitlements / downloads
│   ├── publishcheck/            # PS 规则引擎（唯一权威）
│   └── adminapi/                # 管理端聚合层（编排上面各模块）
├── migrations/
├── sqlc.yaml
├── go.mod
├── Makefile
└── Dockerfile
```

每个业务模块内固定四件套：

```
<module>/
├── service.go      # 业务规则、状态机、事务边界
├── repo.go         # 接口定义 + sqlc 查询封装
├── handler.go      # HTTP 入参/出参、错误映射
└── model.go        # 领域结构体（不直接复用 sqlc 生成类型）
```

### 4.2 模块依赖规则（违反即 review 拒绝）

```mermaid
flowchart TD
    A[adminapi] --> P[project]
    A --> R[release]
    A --> O[offer]
    A --> L[license]
    P --> T[taxonomy]
    R --> T
    R --> V[verification]
    O --> L
    O --> P
    E[entitlement] --> O
    E --> R
    E --> P
    PC[publishcheck] --> P
    PC --> R
    PC --> O
    PC --> L
    PC --> T
```

规则：

1. **只允许依赖上层指向下层**，禁止环。`publishcheck` 可以读所有模块（它是只读校验器），但**任何模块不得依赖 `publishcheck`**（否则校验逻辑渗进业务）。
2. 跨模块调用只经 **service 方法**，禁止 `project` 模块直接写 `releases` 表。
3. 每个模块自己持有事务：跨模块的一致性由**上一层（adminapi / entitlement）开事务**并调多个 service，service 内部接受 `pgx.Tx`。
4. 模块之间不做 RPC、不做事件总线（P0）。需要副作用（如发布后刷统计）用同步调用或 P1 的 outbox。

### 4.3 为什么不用微服务

三个模块加起来不到 2 万行业务代码，拆服务的收益（独立扩缩容）为零，代价（网络故障、分布式事务、部署复杂度、调试成本）全部落在一个人身上。**等出现「某个模块必须独立扩容」的真实证据再拆**，而不是现在猜。

---

## 五、请求链路与中间件

```
Nginx → Go http.Server
  ├─ recover（panic → 500 + 日志 + 不泄漏堆栈）
  ├─ request_id（若上游有则沿用，否则生成）
  ├─ 结构化日志（method, path, status, dur, uid, request_id）
  ├─ 限流（P0：仅登录/领取/下载三类敏感接口，令牌桶内存实现）
  ├─ locale 协商（URL 前缀 > 用户偏好 > Accept-Language > zh-Hans）
  ├─ 认证（session cookie：用户 / admin 两套）
  ├─ 授权（角色 + 资源归属）
  └─ handler → service → repo
```

### 5.1 统一响应

成功：

```json
{ "data": { ... }, "meta": { "locale": "zh-Hans", "is_fallback": false } }
```

失败：

```json
{
  "error": {
    "code": "PROJECT_NOT_PUBLISHED",
    "message": "项目当前不可访问",
    "fields": [{ "field": "slug", "code": "not_found", "message": "项目不存在" }],
    "request_id": "01J..."
  },
  "meta": { "locale": "zh-Hans" }
}
```

- `code` 是稳定枚举，前端据此分支；`message` 可改文案，前端不解析。
- `fields` 仅用于表单类错误，且只含**字段名与短消息**，不返回内部规则实现。

### 5.2 认证

| 端 | 机制 | 说明 |
|----|------|------|
| Web 用户 | HttpOnly + Secure + SameSite=Lax 的 session cookie；服务端存 session 表（P0）或签名 token | 不用 localStorage 存 token |
| Admin | 独立 cookie + **强制 TOTP MFA** | 与前台账号完全隔离，不共享 session |
| API 互调（Web SSR） | 内部 header + 回环地址白名单 | 只允许 127.0.0.1 |

> Admin 的 MFA 在 P0 就要有，因为 P0 只有 `super` 一个账号，它一旦被盗，整个站点失守。

---

## 六、数据访问层

| 项 | 方案 |
|----|------|
| 驱动 | `pgx/v5` + `pgxpool`（`MaxConns` 按 `2×CPU+2`，P0 设 10） |
| 查询 | `sqlc` 生成类型安全代码；`.sql` 文件按模块分目录 |
| 生成物 | `internal/<module>/db/*.go` 提交入库，**禁止手改** |
| 领域模型 | 每个模块 `model.go` 定义领域结构体，由 repo 做 DTO→领域转换。sqlc 类型不外泄到 handler |
| 事务 | 显式：`db.WithTx(ctx, func(tx) error {...})`；禁止在 service 内部隐式开事务嵌套 |
| 迁移 | `goose`，单向；`make migrate` 独立命令，**不在应用启动时自动迁移** |
| 时间 | 全部 `timestamptz`，Go 侧统一 `time.Time`（UTC），只在响应序列化时格式化 |
| 金额 | `int64` minor unit；JSON 里也输出整数 + `currency` 字段，不输出浮点 |

### 6.1 迁移策略

- 文件名 `0001_init.sql` 递增，禁止修改已提交文件。
- 生产迁移用 `goose up` + **PG advisory lock**（`SELECT pg_advisory_lock(...)`），防止多实例并发迁移（虽然 P0 单实例，但别留坑）。
- 破坏性变更走「加列 → 双写 → 回填 → 删列」四步，跨两个发布。

---

## 七、对象存储

### 7.1 Key 规划

| 用途 | Key 格式 | 可变性 |
|------|----------|--------|
| 产物 | `artifacts/<sha256:0:2>/<sha256:2:4>/<sha256>` | **不可变** |
| 项目媒体 | `media/<project_id>/<sha256>.<ext>` | 不可变（同名即同内容） |
| 验证证据 | `evidence/<release_id>/<sha256>` | 不可变 |
| 临时上传 | `_staging/<uuid>` | 可删，生命周期 24h |

### 7.2 上传两阶段（解决「大文件 + 完整性 + 不可覆盖」）

```mermaid
sequenceDiagram
    participant B as 浏览器(Admin)
    participant S as objc-server
    participant O as 对象存储
    B->>S: POST /admin/api/uploads/presign {size, sha256, filename}
    S->>S: 校验大小/类型/配额，生成 staging key
    S-->>B: {upload_url(staging), expires_in}
    B->>O: PUT 直传（不经 Go）
    B->>S: POST /admin/api/uploads/complete {staging_key, sha256}
    S->>O: HEAD 对象（存在？大小一致？）
    S->>O: 流式读取并计算 sha256
    alt 哈希不一致
        S->>O: DELETE staging
        S-->>B: 400 HASH_MISMATCH
    else 一致
        S->>O: CopyObject → artifacts/<hash>（If-None-Match: *）
        S->>O: DELETE staging
        S-->>B: {artifact_id, storage_key, bytes}
    end
```

要点：

- **哈希由服务端重算**，不信客户端声明（客户端声明只用于提前拒绝）。
- **暂存对象防替换**：`CopyObject` 带 `x-amz-copy-source-if-match: <校验时 ETag>`；ETag 不符即失败。COPY 完再 HEAD 目标对象核对 `x-amz-meta-sha256` 与大小，不一致则删除目标并拒绝落库。
- `If-None-Match: *` 保证同一 key 不被覆盖；若已存在且内容相同，视为幂等成功（去重）。
- **落库时记录 `storage_version_id`**（CopyObject 返回的 VersionId）。下载签名固定这个版本，而不是「按 key 取当前版本」。
- 桶开启 **版本控制 + Object Lock**，即使有凭据也无法覆盖历史内容。这是 DB-17 的落地方式——**数据库触发器管不住文件**。
- **权限收窄**：应用身份只能 `PutObject` 到 `_staging/*`，只能 `CopyObject` 到 `artifacts/*`；不给 `artifacts/*` 的直接写权限。凭据泄漏时攻击者也写不进正式区。
- 上传超时与断点：预签名 URL 有效期 1 小时；>100MB 走分片上传（S3 multipart）。

### 7.3 下载

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant S as objc-server
    participant O as 对象存储
    B->>S: POST /api/v1/downloads {artifact_id}
    S->>S: 校验链（user→entitlement→project→release→artifact）
    S->>S: 写 downloads（记账）
    S-->>B: {url, expires_in: 300}
    B->>O: GET（带响应头 Content-Disposition）
```

- 签名 URL TTL 300s，单次用途；**不返回永久链接，不在 HTML 里内联 URL**。
- 签名必须带 `versionId`（固定 `artifacts.storage_version_id`）。
- 响应头固定 `Content-Type: application/octet-stream` + `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`。源码包里可能有 `.html`/`.svg`，按原类型内联渲染就是同源 XSS。
- 拒绝时不区分「无权限」「无权益」「已下架」，统一 `403 DOWNLOAD_NOT_ALLOWED`，真实原因进日志（防探测）。
- CDN 可选：若接 CDN，签名需在边缘可校验（CloudFront signed URL / 阿里云 URL 鉴权），P0 直连对象存储即可。

---

## 八、发布校验器（PS 规则的唯一实现）

### 8.1 为什么只在 Go 实现

- 规则要读多表（项目 + 翻译 + 形态 + offer + license + media + release + artifact），前端拿不到全量数据。
- 规则会随运营调整（PS 表新增行），双端实现必然漂移。
- **前端复制规则的唯一后果是「两端不一致时用户被误导」**。

### 8.2 设计

```go
type Violation struct {
    Code     string // 稳定标识，如 "PS-130"
    Severity string // block | warn | info
    Field    string // "project_translations[zh-Hans].known_issues_md"
    Message  string // 面向作者的中文说明
    Hint     string // 修复建议
}

type Checker interface {
    CheckPublish(ctx context.Context, projectID uuid.UUID) ([]Violation, error)
}
```

- 规则按域分文件：`rules_project.go`（PS-1xx）、`rules_release.go`（PS-2xx）、`rules_verification.go`、`rules_offer.go`、`rules_lifecycle.go`。
- 每个规则函数签名统一 `func(ctx, *Snapshot) []Violation`，`Snapshot` 一次性装载所需数据，避免 N+1。
- **规则编号必须与文档一致**（PS-xxx）。新增规则先改 `PROJECT_STANDARD.md`，再加函数。
- 同一套 checker 被三处调用：
  1. `POST /admin/api/projects/{id}/publish-check`（编辑器里实时显示）
  2. `POST /admin/api/projects/{id}/submit`（提交前阻断）
  3. `POST /admin/api/projects/{id}/publish`（**最终权威**，二次执行）

### 8.3 Admin 侧只做字段级

- 非空、长度、数量、文件类型、文件大小这些**本地可判**的规则，前端即时校验（体验）。
- 业务规则一律调 `publish-check` 接口拿 violation 列表，按 `field` 定位到控件、按 `severity` 决定颜色。
- 不建「规则 JSON 下发 + 前端解释执行」的引擎。收益低、复杂度高、跨语言类型难对齐。

---

## 九、多语言实现

### 9.1 路由与协商

| 位置 | 形式 |
|------|------|
| Web 路由 | `/{locale}/projects/{slug}`，`locale ∈ {zh-Hans, en}`；`/` 按 `Accept-Language` 302 |
| API | `?locale=` 或 `Accept-Language`；响应 `meta.locale` + `meta.is_fallback` |
| Admin | 仅中文即可（P0），但新增文案仍需双语**入库**（分类/标签必须） |

### 9.2 三层资源

| 层 | 存储 | 例子 |
|----|------|------|
| 系统 UI 文案 | 代码内资源文件（`objc-web/messages/{locale}.json`） | 按钮、导航、错误提示 |
| 业务词表 | 数据库翻译表 | 分类、标签、形态、授权条款 |
| 内容 | 数据库翻译表 | 项目标题/描述/版本说明 |

**PS-711 的落地**：写库时校验 `default_locale` 行存在；缺行拒绝提交。

### 9.3 回退与提示

- 服务端统一 fallback，返回实际语言；前端不自行判断。
- `is_fallback=true` 时，内容区顶部显示一条轻提示：「此内容暂无⟨目标语言⟩版本，以下为⟨实际语言⟩原文」。**不弹窗、不阻断**。
- 机翻内容显示角标，hover 说明「由机器翻译，可能存在误差」。

### 9.4 已知坑

- **Next.js App Router 的 `[locale]` 段**：middleware 只做重定向，不做数据获取；locale 必须由 server component 显式传入 API 调用。
- **`hreflang` 与 canonical**：每个语言版本独立 canonical，`x-default` 指向默认语言，否则 SEO 会互相打架。
- **中文 slug 问题**：项目 slug 只允许 `[a-z0-9-]`，中文标题走 `title`，不做 pinyin 转换（转换结果不稳定且不可逆）。

---

## 十、缓存与统计

| 项 | P0 方案 | 理由 |
|----|---------|------|
| 页面缓存 | Next.js 段级缓存 + `revalidate`（详情页 TTL 60s） | 免 Redis |
| 列表缓存 | HTTP `Cache-Control: public, max-age=30, stale-while-revalidate=60` | 够用 |
| 会话 | PostgreSQL session 表 | 单机，量小 |
| 计数 | `project_stats` 定时聚合（进程内 ticker，5 分钟） | 避免每次浏览写库 |
| 限流 | 进程内令牌桶 | 单实例，不需要 Redis |

> P0 **不引入 Redis**。等出现「多实例部署」或「缓存命中率成为瓶颈」的真实证据再加，届时只需替换限流与 session 两个实现。

统计口径（写入 `DATA_MODEL` 对应字段）：

| 指标 | 口径 |
|------|------|
| `view_count` | 详情页 GET 且 `is_bot=false`，同 IP 30 分钟内去重 |
| `download_count` | `downloads` 行数（签名签发即计，不等实际传输完成） |
| `purchase_count` | P1：`orders.status='paid'` 的 item 数 |

---

## 十一、可观测性

| 项 | 方案 |
|----|------|
| 日志 | `log/slog` JSON；必带 `request_id`、`uid`、`path`、`status`、`dur_ms` |
| 错误 | 5xx 与业务异常分两级；业务异常（如校验失败）用 `Warn`，不打堆栈 |
| 指标 | `/metrics` 暴露 Prometheus 文本格式（QPS、延迟分位、下载签发数、校验失败数） |
| 审计 | `audit_logs` 与日志分离：审计是业务数据，日志是运维数据，不混 |
| 追踪 | P0 不做分布式追踪（单体无跨服务调用） |

**必须记录的审计动作**（缺一不可）：项目发布/下架/停售、Release 下架、下载禁用、Offer 关闭、条款新版本、权益撤销/重授、Admin 登录。

---

## 十二、部署

### 12.1 服务清单（docker-compose）

| 服务 | 镜像 | 说明 |
|------|------|------|
| `postgres` | `postgres:16-alpine` | 数据卷持久化；`pg_trgm`、`citext` 扩展 |
| `minio` | `minio/minio` | P0 对象存储；生产可换云 OSS/S3（S3 兼容） |
| `server` | 自建（distroless） | 单进程，暴露 8080；健康检查 `/healthz`、`/readyz` |
| `web` | 自建（node:22-alpine） | Next.js standalone 输出，暴露 3000 |
| `admin` | nginx + 静态包 | 直接由主 nginx 托管，或独立容器 |
| `nginx` | `nginx:alpine` | TLS、路由、gzip/brotli、上传大小限制 |

### 12.2 关键配置

```nginx
client_max_body_size 0;            # 产物直传对象存储，不经 nginx
proxy_request_buffering off;       # 若未来有转发，别缓冲大 body
proxy_read_timeout 300s;

location /api/      { proxy_pass http://server:8080; }
location /admin/api { proxy_pass http://server:8080; }
location /admin/    { alias /srv/admin/; try_files $uri $uri/ /admin/index.html; }
location /          { proxy_pass http://web:3000; }
```

### 12.3 发布流程

```
1. CI：lint + test + build（Go / Web / Admin）
2. 备份：pg_dump（每日）+ 对象存储版本控制（实时）
3. 迁移：goose up（advisory lock，失败即中止发布）
4. 滚动：单机场景下 = 停旧起新（10s 级中断，可接受）
5. 验证：/healthz → 首页 200 → 详情页 200 → 领取链路冒烟
6. 回滚：镜像 tag 回退 + goose down（仅限本次新增迁移，禁止跨版本回滚）
```

### 12.4 备份与恢复

| 对象 | 方式 | 频率 | 恢复演练 |
|------|------|------|----------|
| PostgreSQL | `pg_dump -Fc` + 保留 14 天 | 每日 | 每月一次恢复到临时库 |
| 对象存储 | 版本控制 + 跨桶复制（P1） | 实时 | 半年一次抽样 |
| 配置/密钥 | 不入库，部署时注入 | — | — |

> 没有做过恢复演练的备份等于没有备份。

### 12.5 dev / prod 差异

| 项 | dev（macOS） | prod（Linux） |
|----|--------------|---------------|
| 数据库 | Docker 或本机 PG | 容器 + 独立卷 |
| 对象存储 | MinIO 容器 | MinIO 或云 OSS |
| 邮件 | 写文件（`/tmp/mail`） | SMTP |
| 日志 | 文本彩色 | JSON |
| 认证 | 允许固定验证码调试 | 禁止任何后门 |
| 上传 | 本机磁盘 | 对象存储 |
| 迁移 | 启动前手动 `make migrate` | 部署步骤执行 |

**禁止**：`if env == "dev"` 分支里放宽校验、跳过 MFA、返回测试数据。开发便利不应进入生产路径。

---

## 十三、安全基线（P0 必做）

| 项 | 做法 |
|----|------|
| 密码 | Argon2id（或 bcrypt cost≥12）；禁止明文/MD5 |
| 会话 | HttpOnly + Secure + SameSite；登出即失效；30 天绝对过期 |
| CSRF | 状态变更接口校验 `Origin` + double-submit token |
| 上传 | 类型白名单、大小限制、文件名净化、内容嗅探；**永不执行** |
| XSS | 富文本 MD 渲染走白名单（remark + rehype-sanitize），禁用 raw HTML |
| SQL | 全部参数化（sqlc 生成）；禁止字符串拼接 |
| 越权 | 每个 handler 显式校验资源归属；下载走校验链 |
| 敏感信息 | IP 存哈希；日志禁打邮箱/token/密钥 |
| 依赖 | `govulncheck` + `npm audit` 在 CI 跑（不阻断 P0，但每周看一次） |
| 管理端 | MFA + IP 白名单（可选）+ 独立域名或路径前缀 |

---

## 十四、P0 / P1 / P2 边界与触发条件

| 能力 | P0 | 触发升级的条件 | P1/P2 需要新增什么 |
|------|:--:|----------------|--------------------|
| 项目/版本/产物/媒体 | ✅ | — | — |
| 免费领取 + 签名下载 | ✅ | — | — |
| 发布校验（PS 全量） | ✅ | — | — |
| 作者自述验证（L1） | ✅ | — | — |
| 订单/支付/退款/对账 | ❌ | 免费链路跑通且日领取 > 50 | `order` 模块 + provider 适配器 + `cmd/worker`（回调） |
| 平台构建验证（L2） | ❌ | 作者主动申请的构建 > 20 个/月 | `builder` 模块 + `build_jobs` 表 + 独立 macOS 节点 + 五条隔离（PS-307） |
| 安全/静态/依赖扫描 | ❌ | 出现首次恶意代码投诉 | 扫描 worker + 隔离执行环境 |
| 评价/收藏 | ❌ | 单项目下载 > 100 | `community` 模块 |
| 第三方卖家入驻 | ❌ | 自营 SKU > 100 且供不应求 | `seller` 模块 + 分账（需持牌/服务商）+ 结算对账 |
| 搜索增强（中文分词） | ❌ | 项目 > 1,000 或搜索跳出率异常 | `zhparser`/`pg_bigm` 扩展 + 索引重建 |
| 邮件通知 | ❌ | 领取后无回访 | SMTP + 模板 |
| 多实例部署 | ❌ | 单机 CPU 持续 > 70% | Redis（session/限流）+ 对象存储 CDN |

---

## 十五、常见坑（提前写下来，省一次事故）

1. **macOS 开发机与 Linux 生产机的文件系统大小写差异**：产物文件名可能冲突。入库前统一 `strings.ToLower` 校验重复。
2. **`timestamptz` 存了、前端还是错**：Next.js SSR 与浏览器时区不同，所有时间格式化必须在客户端或显式传入 `timeZone`，否则「刚刚更新」会显示成「8 小时前」。
3. **预签名 URL 的 `Content-Disposition` 中文文件名**：必须 `filename*=UTF-8''...` 编码，否则下载得到乱码文件名。
4. **大文件上传的内存**：`CopyObject` 是服务端内部操作，不占应用内存；但如果你用「下载到本地再上传」的实现，2GB 会 OOM。用 `UploadPartCopy` 或直接 `CopyObject`。
5. **`pg_trgm` 的 GIN 索引在小表上可能反而慢**：<500 行时顺序扫描更快，P0 可以先不建索引，等数据量上来再加（但要留迁移）。
6. **Next.js 的 `revalidate` 与用户态混用**：详情页含「我已领取」状态，属于用户私有内容，必须走客户端请求或 dynamic rendering，不能整页 ISR 缓存，否则 A 用户看到 B 用户的按钮状态。
7. **MinIO 的默认签名 region**：`us-east-1` 写错会导致 `SignatureDoesNotMatch`，这是最常见的接入故障。
8. **Go 的 `time.Time` JSON 序列化**：默认 RFC3339，前端 `new Date()` 可解析；但 `null` 时间要处理成 `omitempty` 或显式 nullable，否则前端拿到 `"0001-01-01T00:00:00Z"`。
9. **AntD 与 Tailwind 的样式冲突**：Admin 用 AntD，Web 用 Tailwind，**不要混用**；Admin 不要引 Tailwind 的 preflight，会打乱 AntD 基础样式。
10. **对象存储的 `Object Lock` 一旦开启无法关闭**：dev 环境不要开，prod 才开，且保留期先设短（如 30 天）跑一段时间再调长。

---

## 十六、架构验收清单（写代码前先过一遍）

- [ ] 每个模块都能单独跑测试，不依赖 HTTP
- [ ] 没有任何 handler 直接调用 sqlc 查询（必须经 service）
- [ ] 事务边界清晰：一个 HTTP 请求最多一个写事务
- [ ] 所有 PS 规则只有一个实现，且编号与文档一致
- [ ] 上传、下载都不经过 Go 进程转发大文件
- [ ] 下载链路有覆盖全部分支的单元测试（含 unlisted / disabled / delisted）
- [ ] locale 回退有测试：缺 en 时返回 zh-Hans 且 `is_fallback=true`
- [ ] 迁移可重复执行且幂等（`goose up` 两次不报错）
- [ ] 删除数据库后能从空库 + 迁移 + 种子数据完整拉起
- [ ] `docker compose up` 在干净机器上一条命令可跑通（含 MinIO 初始化）
