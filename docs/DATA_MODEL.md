# DATA_MODEL.md — OpenProjects 核心数据模型

| 项目 | 内容 |
|------|------|
| 文档版本 | **v0.3** |
| 对应产品 | objc.com — Project Marketplace |
| 状态 | 待评审（未冻结） |
| 作者 | 司南（产品）/ 栈师（工程复核） |
| 日期 | 2026-11-29（最后修订 2026-11-30） |
| 适用范围 | `objc-server`（PostgreSQL 15+）、`objc-web`、`objc-admin` |

> 本文档是 `contracts/openapi.yaml`、Go 结构体、sqlc 查询与三端表单的**唯一上游事实源**。顺序永远是：改本文档 → 改契约 → 改代码。

> 管理员注销通过删除当前 `actor_type=admin` 会话使旧 Cookie 失效；同一个注销操作不得删除普通用户会话。此项沿用现有 sessions 表。

## 变更记录

| 版本 | 日期 | 变更摘要 |
|------|------|----------|
| v0.1 | 2026-11-29 | 首版。Project/Release/Artifact/Verification/Order/Entitlement 主线。 |
| v0.2 | 2026-11-29 | **移除 `project.kind` 四态**，改为公开状态/销售状态/提供物/授权四维解耦。新增 maturity、maintenance_status、development_method、media_purpose；`source_origin` 与开发方式分离。技术规格下沉 Release（`release_tags`），项目级标签仅作聚合筛选。验证改为「多能力 + 多环境 + 追加记录 + 派生视图」，删除 `releases.verification_level` 存储列。License 拆出不可变 `license_versions`。Entitlement 增加授权范围与撤销/重授兼容。新增对象存储不可变策略与下载校验链。约束与规则编号按域重构（DB-xx / PS-xxx 一一对应）。 |
| v0.3 | 2026-11-30 | **补齐 Offer↔Artifact 交付关系**：新增 `offer_artifacts` 交付清单与 `entitlement_artifacts` 权益快照，下载鉴权以快照为准，杜绝「免费权益下付费文件」。Entitlement 唯一索引加入 `release_id`，支持同一 Offer 分版本获取。`maintenance_status` 增加 `unknown`。`artifacts` 增加 `storage_version_id`（下载固定对象版本）。`downloads` 更名 `download_requests` 并明确「签发≠下载完成」。新增项目级紧急封禁字段。约束扩至 DB-24。 |
| v0.4 | 2026-12-02 | **第三方项目整理（开源收录/历史翻新/技术评测）结构化来源**：Project 层新增 `original_author` / `upstream_repo_url` / `upstream_spdx` / `curation_note`；Release 层新增 `upstream_version` / `upstream_commit_sha` / `upstream_spdx`（版本级覆盖）/ `modification_note` / `redistribution_status` / `redistribution_basis` / `third_party_note`。新增 PS-117（上游来源可核对）与 PS-406（再分发授权红线：prohibited/unknown 版本禁止挂 source/binary Offer）。身份区分：平台是整理者/修复者/验证者，不得冒充原始作者。 |
| v0.5 | 2026-12-02 | **第三方分发渠道**：`artifacts` 的 `storage_key` / `bytes` / `sha256` 放开为可空（`storage_key` 为空表示仅第三方分发；平台托管仍强制三者齐全）。新增 `artifact_locations`：把「文件身份」与「分发位置」解耦，渠道可增删改（换失效链接、加备用镜像）而不产生新 Release，支持服务商/链接/提取码/大小/哈希/有效期/首选/状态/最后检查/说明。`download_requests` 增加 `location_id`（渠道删除时置空）。新增 PS-407（可分发产物必须有可用渠道）、PS-408（未核实 SHA256 不得冒充已验证）、PS-409（付费 Offer 建议私有 OSS）。 |

---

## 一、核心决策：项目不是一个「类型」，是一组「能力组合」

### 1.1 为什么删掉 `kind`

v0.1 用 `paid | free | open_source | showcase` 四态描述项目，这是错的。四种状态在真实世界里会同时存在于同一个项目：

| 真实场景 | 免费源码 | 付费源码 | 开源仓库 | 商业授权 | 试玩 | 编译产物 |
|----------|:--------:|:--------:|:--------:|:--------:|:----:|:--------:|
| 仅展示的概念作品 | — | — | — | — | 链接 | — |
| 免费工具 | ✓ | — | ✓ | — | — | ✓ |
| 双版本（基础版免费 / 完整版付费） | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 开源项目索引 | — | — | ✓ | — | ✓ | — |
| 商业组件（只卖授权与产物，不给源码） | — | — | — | ✓ | — | ✓ |
| 历史项目（源码在，跑不起来） | — | — | — | — | 历史截图 | — |

一个项目会从「仅展示」长到「试玩」再到「免费源码」再到「付费源码」甚至「开源」。如果用枚举类型，每次演进都要新建项目，历史链接、评价、下载记录全部断裂。**这是不可接受的。**

### 1.2 四个正交维度

| 维度 | 载体 | 回答的问题 |
|------|------|-----------|
| **公开状态** | `projects.status` | 这个项目在站上是否可见？ |
| **销售状态** | `projects.sales_status` | 还能不能下单买？ |
| **提供物** | `offers`（1..N） | 用户能从平台拿到什么？（源码/产物/试玩/仓库/授权） |
| **获取条件** | `offers.access_policy` | 匿名？登录？付费？ |
| **授权条款** | `license_versions`（不可变） | 拿到之后能怎么用？ |

「仅展示（showcase）」不是类型，而是**派生结论**：一个已发布项目没有任何 `delivery_type in ('source','binary')` 的活跃 Offer 时，前端就渲染成展示型（不出现下载/购买入口）。业务规则里继续沿用「展示型」这个说法，但它不落库。

### 1.3 派生标签（前端/筛选用，不落库为枚举）

| 派生标签 | 判定 |
|----------|------|
| 可免费获取源码 | 存在 `delivery_type='source' AND access_policy IN ('public','login') AND is_active` |
| 可付费获取源码 | 存在 `delivery_type='source' AND access_policy='purchase' AND is_active` |
| 提供编译产物 | 存在 `delivery_type='binary'` |
| 提供试玩 | 存在 `delivery_type='demo'` |
| 提供外部仓库 | 存在 `delivery_type='repository'` |
| 仅展示 | 已发布且不存在 `source`/`binary` 类 Offer |

为支撑发现页筛选，`projects` 上保留 5 个**冗余布尔缓存**（`has_*`），由 `offers` 的触发器维护。缓存只用于索引与筛选，权威数据永远在 `offers`。

---

## 二、设计原则（冲突时按序裁决）

| # | 原则 | 落地 |
|---|------|------|
| P1 | **Project 是根对象**，形态由组合决定，不用枚举类型 | `offers` 多形态并存；不设 `kind` 列 |
| P2 | **Release 是一级对象**，技术规格以版本为准 | `release_tags` + `releases.toolchain/min_os_version`；项目级标签是聚合 |
| P3 | **Artifact 不可变、内容寻址** | `sha256` + 只读对象存储 + `sealed` 触发器三重保障 |
| P4 | **Verification 追加式，且能力不互相替代** | 静态扫描 / 安全扫描 / 依赖扫描 / 构建 / 运行 各自成记录 |
| P5 | **多语言用翻译表**，回退显式、机翻标记 | `*_translations(entity_id, locale, ...)` |
| P6 | **金额整数最小单位** | `bigint` + `_minor`；禁浮点 |
| P7 | **权益来自凭证，凭证来自授予或支付** | 下载校验链：user → entitlement → project → release → artifact |
| P8 | **状态机显式，且「下架/停售/版本下架/禁下载」是四件事** | 四个独立开关，互不隐含 |
| P9 | **交易与账务只增不删** | 触发器拒绝 DELETE；软删仅限草稿内容 |
| P10 | **授权条款不可变** | `license_versions` 发布后禁改；订单与权益指向具体版本 |
| P11 | **申报值与验证事实分离** | `build_status` 是作者申报；平台证据在 `verifications`；二者并列展示，冲突不静默 |
| P12 | **地区/币种/渠道解耦** | 项目不带国家；价格按币种成行；订单带 `region`；支付走 provider 适配器 |

---

## 三、全局约定

| 约定 | 取值 |
|------|------|
| 主键 | `uuid default gen_random_uuid()` |
| 时间 | `timestamptz`，UTC 存储，展示层转时区 |
| 命名 | 表复数蛇形；外键 `<entity>_id`；布尔 `is_*` 或过去分词 |
| 金额 | `bigint`，字段 `*_minor` |
| 币种 | `char(3)` ISO-4217 大写 |
| 语言 | BCP-47：`zh-Hans` / `zh-Hant` / `en` / `ja` |
| 枚举 | `text + CHECK`，不用 PG `enum` |
| 软删 | `deleted_at` + 部分唯一索引 |
| 扩展 | `citext`、`pg_trgm`；中文全文（zhparser/pg_bigm）列 P2 |
| 表标注 | `[P0]` 垂直切片必需　`[P1]` 交易期　`[P2]` 生态期 |

> **P0 只建 `[P0]` 表。** `[P1]/[P2]` 表在本文件中给出结构，是为了让 P0 的字段与状态机不被将来的交易链路推翻，不是要求现在就建。

---

## 四、多语言模型

### 4.1 方案选择

| 方案 | 结论 | 原因 |
|------|------|------|
| 平铺 `*_en` 列 | 否 | 加语言要改表、改查询、改三端表单 |
| 单列 JSONB | 否（仅可用于非检索富文本缓存） | 无法索引筛选、无法约束必填、校验全压应用层 |
| 翻译表 `*_translations` | **采用** | 可索引、可约束、可统计覆盖率、可标记机翻、可按语言独立审校 |

### 4.2 语言注册表与回退

```sql
CREATE TABLE locales (
  code        text PRIMARY KEY,               -- 'zh-Hans' | 'en' | 'ja'
  name_native text NOT NULL,
  name_en     text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  sort        int NOT NULL DEFAULT 100
);
```

回退链（服务端统一实现，三端不各写一遍）：

1. 精确匹配请求 locale（URL 前缀 > 用户偏好 > `Accept-Language`）。
2. 未命中 → 该实体 `default_locale` 对应行。
3. 仍未命中 → 平台兜底 `zh-Hans`。
4. **响应必须返回实际 `locale` 与 `is_fallback=true`**；前端据此显示「暂无英文版本，展示简体中文原文」。

### 4.3 内容语言要求（P0）

| 对象 | 要求 |
|------|------|
| 系统 UI 文案 | 中英双语**必须**齐全（缺失即上线阻断） |
| 分类、标签、受控词表 | 中英双语**必须**齐全（Admin 新增时必须填两语） |
| 项目内容 | **仅要求 `default_locale` 完整**；其他语言可缺、可机翻、可后补 |
| 机器翻译 | `is_machine_translated=true` + 前端角标 |

> 不强制发布者填双语。要求普通人写两种语言的营销文案，等于逼他机翻，反而降低真实性。

### 4.4 技术属性也必须翻译

分类与标签是被筛选和被搜索的对象，翻译不能放前端字典：

```sql
categories(id, slug, parent_id, sort, is_active)
category_translations(category_id, locale, name, description, PRIMARY KEY(category_id, locale))
tags(id, slug, kind, is_active, sort)
tag_translations(tag_id, locale, name, PRIMARY KEY(tag_id, locale))
tag_aliases(tag_id, alias, locale)            -- 中文别名："苹果"→ios、"虚幻"→unreal
```

`tags.kind`：

| kind | 示例 | 说明 |
|------|------|------|
| `platform` | ios, macos, web, windows, android, linux | 运行平台 |
| `language` | swift, objective-c, typescript, go, cpp, python | 开发语言 |
| `framework` | swiftui, uikit, react, nextjs, flutter, unity | 框架/引擎 |
| `topic` | game, tool, library, framework, template, sample, ai | 用途品类 |
| `environment` | xcode26, node22, jdk21, dotnet8 | 技术环境（版本级） |

规则：技术属性只能取自词表，禁止自由文本；新增取值必须两语齐全。

---

## 五、实体总览

```mermaid
erDiagram
    PROJECT ||--o{ PROJECT_TRANSLATION : i18n
    PROJECT ||--o{ MEDIA : showcases
    PROJECT ||--o{ OFFER : offers
    PROJECT ||--o{ RELEASE : releases
    PROJECT ||--o{ PROJECT_TAG : aggregate_tags
    PROJECT ||--o| PROJECT_STAT : stats
    OFFER }o--o| LICENSE : under
    OFFER ||--o{ OFFER_PRICE : priced
    LICENSE ||--o{ LICENSE_VERSION : versions
    LICENSE_VERSION ||--o{ LICENSE_VERSION_TRANSLATION : i18n
    RELEASE ||--o{ RELEASE_TAG : tech_specs
    RELEASE ||--o{ RELEASE_TRANSLATION : i18n
    RELEASE ||--o{ ARTIFACT : ships
    RELEASE ||--o{ VERIFICATION : verified
    ARTIFACT ||--o{ VERIFICATION : target
    ENTITLEMENT }o--|| OFFER : granted_by
    ENTITLEMENT }o--|| LICENSE_VERSION : licensed
    ENTITLEMENT ||--o{ DOWNLOAD : delivers
    ENTITLEMENT }o--|| USER : owned_by
    DOWNLOAD }o--|| ARTIFACT : source
```

模块与表（对应 `objc-server/internal/`）：

| 模块 | 表 | 阶段 |
|------|-----|------|
| identity | `users`、`admin_users`、`locales` | P0 |
| taxonomy | `categories`、`category_translations`、`tags`、`tag_translations`、`tag_aliases` | P0 |
| project | `projects`、`project_translations`、`project_forms`、`project_tags`、`project_stats`、`media`、`media_captions` | P0 |
| release | `releases`、`release_translations`、`release_tags`、`artifacts` | P0 |
| verification | `verifications`（+ 视图） | P0（仅 L0/L1） |
| license | `licenses`、`license_versions`、`license_version_translations` | P0 |
| offer | `offers`、`offer_prices`、`offer_artifacts` | P0 |
| entitlement | `entitlements`、`entitlement_artifacts`、`download_requests` | P0 |
| 预览 | `preview_tokens`（Admin 草稿预览的短时凭证，30 分钟过期） | P0 |
| admin | `moderation_cases`、`reports`、`audit_logs`、`settings` | P0 |
| order | `orders`、`order_items`、`payments`、`refunds`、`disputes`、`reconciliation_batches` | P1 |
| community | `reviews`、`favorites` | P1 |
| builder | （无表；届时新增 `build_jobs`、`build_nodes`） | P2 |

---

## 六、枚举全表

```sql
project_status:       draft | in_review | rejected | published | delisted | archived
sales_status:         not_for_sale | on_sale | suspended
maturity:             concept | prototype | in_progress | usable | complete
maintenance_status:   unknown | active | low_activity | unmaintained | archived
development_method:   handwritten | ai_assisted | ai_generated | mixed | unknown
source_origin:        self_authored | work_for_hire | licensed | open_source_derivative | third_party_resale

release_status:       draft | published | unlisted
download_status:      enabled | disabled
redistribution_status: allowed | restricted | prohibited | unknown
build_status:         unknown | passing | failing | partial
runtime_status:       unknown | running | not_running | partial

media_kind:           image | gif | video
media_purpose:        live | historical | concept | technical | artwork

offer_delivery_type:  source | binary | demo | repository | license
access_policy:        public | login | purchase
grant_scope:          single_release | all_releases | include_future

license_kind:         personal | commercial | team | extended | open_source

verification_kind:    static_scan | security_scan | dependency_scan | build | run
verification_result:  pass | fail | unknown | skipped
performer_type:       author | admin | system | platform

entitlement_status:   active | expired | revoked
entitlement_source:   free | purchase | grant | import

order_status:         pending | paid | closed | refunded | partially_refunded
payment_status:       created | succeeded | failed | refunded
refund_status:        requested | approved | rejected | succeeded | failed
payment_provider:     wechat | alipay | stripe | manual | none

moderation_status:    open | approved | rejected | escalated
```

---

## 七、状态机与四个独立开关

### 7.1 状态机

| 实体 | 允许迁移 |
|------|----------|
| Project.status | `draft → in_review → published / rejected`；`rejected → draft`；`published ⇄ delisted`；`* → archived`（终态，需 super 操作） |
| Project.sales_status | `not_for_sale → on_sale`（需 ≥1 个可售 Offer）；`on_sale ⇄ suspended`；`* → not_for_sale` |
| Release.status | `draft → published → unlisted`；`unlisted → published`（限 30 天内，防任意复活） |
| Release.download_status | `enabled ⇄ disabled` |
| Entitlement | `active → expired`（到期）；`active → revoked`；`revoked` 不可复活，重新授予 = 新记录 |
| Order | `pending → paid`；`pending → closed`；`paid → refunded / partially_refunded` |
| Refund | `requested → approved → succeeded`；`requested → rejected`；`approved → failed → requested` |

### 7.2 「下架 / 停售 / 版本下架 / 禁止下载」是四件不同的事

| 运营动作 | 改动 | 详情页可见 | 新下单 | 已有用户下载 | 典型场景 |
|----------|------|:----------:|:------:|:------------:|----------|
| 项目下架 | `projects.status='delisted'` | 否（直接访问给提示） | 否 | **可** | 内容有问题但已售用户的权益必须保住 |
| 停止销售 | `projects.sales_status='suspended'` | 是 | 否 | 可 | 促销结束、暂不接单 |
| 版本下架 | `releases.status='unlisted'` | 是（该项目下不列出该版本） | 按 Offer | **可**（scope 覆盖则仍可下） | 该版本有严重 bug，引导用户用新版 |
| 禁止下载 | `releases.download_status='disabled'` | 是（标注不可下载） | 否 | **否** | 安全事件、版权投诉、恶意代码 |
| 关闭提供物 | `offers.is_active=false` | 入口消失 | 否 | 已签发的 entitlement 不受影响 | 免费活动结束 |

> 权益一旦签发，就与「当前是否在售」解耦。这是对已购用户的基本尊重，也是避免退款纠纷的前提。唯一能强制剥夺已签发权益的只有 `disable download`（安全/法律原因），且必须记录原因、可审计。

---

## 八、表定义

### 8.1 身份 `[P0]`

```sql
CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext UNIQUE NOT NULL,
  password_hash     text,
  display_name      text NOT NULL,
  avatar_media_id   uuid,
  locale            text NOT NULL DEFAULT 'zh-Hans' REFERENCES locales(code),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  email_verified_at timestamptz,
  last_login_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);

CREATE TABLE admin_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL CHECK (role IN ('super','ops','reviewer','finance')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  mfa_secret    text,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
```

> 角色四档保留设计，P0 实际只用 `super` 一个账号，不建多人审核流。字段与 CHECK 先留好，避免以后改表。

### 8.2 分类与标签 `[P0]`

```sql
CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug       text UNIQUE NOT NULL,
  parent_id  uuid REFERENCES categories(id),
  sort       int NOT NULL DEFAULT 100,
  is_active  boolean NOT NULL DEFAULT true
);

CREATE TABLE tags (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug      text UNIQUE NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('platform','language','framework','topic','environment')),
  is_active boolean NOT NULL DEFAULT true,
  sort      int NOT NULL DEFAULT 100
);

CREATE TABLE tag_aliases (
  tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  alias  text NOT NULL,
  locale text REFERENCES locales(code),
  PRIMARY KEY (tag_id, alias)
);
```

### 8.3 项目 `[P0]`

```sql
CREATE TABLE projects (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                text UNIQUE NOT NULL,
  status              text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','in_review','rejected','published','delisted','archived')),
  sales_status        text NOT NULL DEFAULT 'not_for_sale'
                        CHECK (sales_status IN ('not_for_sale','on_sale','suspended')),
  primary_release_id  uuid,
  primary_category_id uuid REFERENCES categories(id),
  default_locale      text NOT NULL DEFAULT 'zh-Hans' REFERENCES locales(code),

  -- 结构化属性（项目级）
  maturity            text NOT NULL DEFAULT 'prototype'
                        CHECK (maturity IN ('concept','prototype','in_progress','usable','complete')),
  maintenance_status  text NOT NULL DEFAULT 'unknown'
                        CHECK (maintenance_status IN ('unknown','active','low_activity','unmaintained','archived')),
  development_method  text NOT NULL DEFAULT 'handwritten'
                        CHECK (development_method IN ('handwritten','ai_assisted','ai_generated','mixed','unknown')),
  source_origin       text NOT NULL DEFAULT 'self_authored'
                        CHECK (source_origin IN ('self_authored','work_for_hire','licensed','open_source_derivative','third_party_resale')),
  source_origin_note  text,                       -- 权属说明/授权方/上游仓库与许可证
  license_note        text,                       -- 第三方依赖与商业素材说明
  original_author     text,                       -- 原始作者（第三方整理项目；平台身份是整理者，不得填成自己）
  upstream_repo_url   text,                       -- 上游仓库地址（open_source_derivative 必填，PS-117）
  upstream_spdx       text,                       -- 上游许可证 SPDX（未知允许留空，但源码再分发会被 PS-406 拦截）

  -- 归属（P2 卖家入驻预留）
  owner_type          text NOT NULL DEFAULT 'platform' CHECK (owner_type IN ('platform','seller')),
  owner_id            uuid,

  -- 运营
  is_featured         boolean NOT NULL DEFAULT false,
  featured_rank       int,
  published_at        timestamptz,
  delisted_at         timestamptz,
  archived_at         timestamptz,

  -- 紧急封禁（恶意代码/侵权/密钥泄漏）：项目级一刀切禁下载，页面仍可见并说明
  download_blocked        boolean NOT NULL DEFAULT false,
  download_blocked_reason text,
  download_blocked_at     timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz,

  -- 派生缓存（由 offers 触发器维护，仅用于筛选）
  has_free_source     boolean NOT NULL DEFAULT false,
  has_paid_source     boolean NOT NULL DEFAULT false,
  has_binary          boolean NOT NULL DEFAULT false,
  has_demo            boolean NOT NULL DEFAULT false,
  has_repo_link       boolean NOT NULL DEFAULT false
);

CREATE INDEX idx_projects_discover ON projects (status, is_featured DESC, published_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX idx_projects_category ON projects (primary_category_id, status);
CREATE INDEX idx_projects_free     ON projects (published_at DESC) WHERE has_free_source AND status='published';
```

#### 属性取值口径（写死，避免各端各理解）

| 字段 | 取值 | 判定标准 |
|------|------|----------|
| `maturity` | `concept` | 只有设计/设想，代码不可运行 |
| | `prototype` | 能跑 demo，功能大面积缺失 |
| | `in_progress` | 主要功能在开发，部分可用 |
| | `usable` | 核心功能可用，非关键功能缺失 |
| | `complete` | 宣称的功能均可用（不代表无 bug） |
| `maintenance_status` | `active` | 近 3 个月有提交/发版 |
| | `low_activity` | 3–12 个月无更新 |
| | `unmaintained` | 超过 12 个月无更新，且作者不再处理问题 |
| | `archived` | 明确只读，不再接受任何变更 |
| | `unknown` | 作者未确认或无法判断（历史项目、作者失联、二手项目常见）。**允许**，不得因为必填而被迫猜测 |
| `development_method` | `handwritten` | 人工编写，AI 仅编辑器补全 |
| | `ai_assisted` | AI 参与生成，人工审校为主 |
| | `ai_generated` | 主要由 AI 生成，人工少量修改 |
| | `mixed` | 无法简单归为上述之一 |
| `source_origin` | `self_authored` | 本人/本团队原创 |
| | `work_for_hire` | 委托开发，已获转让 |
| | `licensed` | 已获原作者授权分发/转售 |
| | `open_source_derivative` | 基于开源项目二次开发（须填上游与 SPDX） |
| | `third_party_resale` | 代理销售第三方作者作品（须填授权方） |

> **`development_method` 与 `source_origin` 必须分开**：AI 辅助是「怎么写的」，权属是「凭什么能卖」。二者混在一列会让「AI 生成但我拥有版权」这种最常见的情况无法表达。

#### 第三方整理字段（Project 层默认 + Release 层覆盖）

| 字段 | 层 | 说明 |
|------|----|------|
| `original_author` | Project | 原始作者。**平台是整理者/修复者/移植者/验证者，身份不得混淆**（PS-117） |
| `upstream_repo_url` | Project | 上游仓库地址；`open_source_derivative` 必填且必须可核对 |
| `upstream_spdx` | Project | 上游许可证 SPDX 默认值；未知允许留空，但 PS-406 会拦源码分发 |
| `curation_note` | Project translations | 平台整理说明（多语言） |
| `upstream_version` / `upstream_commit_sha` | Release | 该版本基于的上游基线；不同 Release 可基于不同 commit |
| `upstream_spdx`（Release） | Release | 覆盖项目级默认；不同版本可以有不同许可证基线 |
| `modification_note` | Release translations | 平台修复与迁移说明（多语言） |
| `redistribution_status` | Release | `allowed / restricted / prohibited / unknown`；`restricted` 必填 `redistribution_basis` |
| `third_party_note` | Release | 源码许可证不覆盖的素材/音乐/字体/SDK 限制逐项说明 |

> **红线（PS-406，仅第三方权属项目）**：`source_origin` 为 `open_source_derivative`/`licensed`/`third_party_resale` 时，`redistribution_status` 为 `prohibited` 或 `unknown` 的版本，其产物不得挂到 `source/binary` 可分发 Offer；`repository` 外链与展示型资料不受限。**平台验证通过不等于取得分发授权。**

```sql
CREATE TABLE project_translations (
  project_id            uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  locale                text NOT NULL REFERENCES locales(code),
  title                 text NOT NULL,
  tagline               text,
  description_md        text NOT NULL,
  requirements_md       text,                     -- 环境/依赖要求
  what_works_md         text NOT NULL,            -- 已实现
  not_implemented_md    text,                     -- 未实现
  known_issues_md       text NOT NULL,            -- 已知问题（必填）
  completion_note_md    text,                     -- 完成度说明（未完成项目必填）
  curation_note         text,                     -- 平台整理说明（整理者身份与贡献，PS-117）
  seo_title             text,
  seo_description       text,
  is_machine_translated boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, locale)
);
```

```sql
-- 形态标签：决定 PS-503 的资料要求规则集（与可自由扩展的 topic 标签分开）
CREATE TABLE project_forms (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  form       text NOT NULL CHECK (form IN ('gui_app','game','cli','server','library','template','historical','unfinished')),
  PRIMARY KEY (project_id, form)
);

CREATE TABLE project_tags (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  tag_id     uuid NOT NULL REFERENCES tags(id),
  source     text NOT NULL DEFAULT 'derived' CHECK (source IN ('declared','derived')),
  PRIMARY KEY (project_id, tag_id)
);
CREATE INDEX idx_project_tags_tag ON project_tags (tag_id);

CREATE TABLE project_stats (
  project_id     uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  view_count     bigint NOT NULL DEFAULT 0,
  download_count bigint NOT NULL DEFAULT 0,
  purchase_count bigint NOT NULL DEFAULT 0,
  rating_avg     numeric(3,2) NOT NULL DEFAULT 0,
  rating_count   int NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
```

`project_tags.source`：`declared` = 作者声明的项目整体支持范围；`derived` = 从已发布版本的技术标签汇总。发现页筛选读 `project_tags`（聚合），详情页技术规格读 `release_tags`（权威）。

### 8.4 媒体 `[P0]`

```sql
CREATE TABLE media (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  release_id  uuid REFERENCES releases(id) ON DELETE SET NULL,   -- 空 = 项目级资料
  kind        text NOT NULL CHECK (kind IN ('image','gif','video')),
  purpose     text NOT NULL CHECK (purpose IN ('live','historical','concept','technical','artwork')),
  storage_key text NOT NULL,
  mime        text NOT NULL,
  bytes       bigint NOT NULL,
  width       int,
  height      int,
  duration_ms int,
  sha256      char(64) NOT NULL,
  is_primary  boolean NOT NULL DEFAULT false,
  sort        int NOT NULL DEFAULT 100,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_media_project ON media (project_id, purpose, sort);

CREATE TABLE media_captions (
  media_id uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  locale   text NOT NULL REFERENCES locales(code),
  caption  text NOT NULL,
  PRIMARY KEY (media_id, locale)
);
```

`purpose` 是本轮新增的关键字段，前端据此分区展示、审核据此判断真实性：

| purpose | 含义 | 展示位置 | 可否作为「真实性证据」 |
|---------|------|----------|------------------------|
| `live` | 本项目实际运行界面（当前主推版本） | 详情页首屏画廊 | 是 |
| `historical` | 历史版本/旧环境/已停产资料 | 「历史资料」折叠区 | 是（但标注版本/年份） |
| `concept` | 概念图、设计稿、AI 生成示意 | 「概念示意」独立区，强制角标 | **否** |
| `technical` | 架构图、流程图、数据模型、ER 图 | 技术说明区 | 否（但服务端类项目必备） |
| `artwork` | 封面/宣传图/Logo | 封面位 | 否 |

### 8.5 版本 `[P0]`

```sql
CREATE TABLE releases (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  version            text NOT NULL,
  build_number       text,
  channel            text NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable','beta')),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unlisted')),
  download_status    text NOT NULL DEFAULT 'enabled' CHECK (download_status IN ('enabled','disabled')),

  -- 作者申报（不被平台验证结果覆盖）
  build_status       text NOT NULL DEFAULT 'unknown'
                       CHECK (build_status IN ('unknown','passing','failing','partial')),
  runtime_status     text NOT NULL DEFAULT 'unknown'
                       CHECK (runtime_status IN ('unknown','running','not_running','partial')),
  declared_at        timestamptz,

  -- 技术规格（版本级权威）
  min_os_version     text,
  toolchain          jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- {"xcode":"26.1","swift":"6.2","sdk":"iphoneos26.1","node":"22.3","note":"..."}

  -- 第三方整理：上游基线与再分发（原创项目全部留空/unknown）
  upstream_version      text,                   -- 基于的上游版本
  upstream_commit_sha   text,                   -- 基于的上游 commit（可核对）
  upstream_spdx         text,                   -- 该版本对应的上游许可证（可覆盖项目级默认）
  redistribution_status text NOT NULL DEFAULT 'unknown'
                          CHECK (redistribution_status IN ('allowed','restricted','prohibited','unknown')),
  redistribution_basis  text,                   -- 授权依据（restricted 必填，PS-406）
  third_party_note      text,                   -- 第三方素材/SDK 资源限制说明

  bytes_total        bigint NOT NULL DEFAULT 0,
  artifact_count     int NOT NULL DEFAULT 0,
  sealed             boolean NOT NULL DEFAULT false,
  sealed_at          timestamptz,
  released_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version, channel)
);
CREATE INDEX idx_releases_project ON releases (project_id, released_at DESC);
```

```sql
CREATE TABLE release_translations (
  release_id      uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  locale          text NOT NULL REFERENCES locales(code),
  notes_md        text NOT NULL,
  known_issues_md text,
  install_md      text,
  modification_note text,                       -- 平台修复与迁移说明（身份=修复者，PS-117）
  is_machine_translated boolean NOT NULL DEFAULT false,
  PRIMARY KEY (release_id, locale)
);

CREATE TABLE release_tags (                       -- 版本级技术规格（权威）
  release_id uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  tag_id     uuid NOT NULL REFERENCES tags(id),
  PRIMARY KEY (release_id, tag_id)
);
```

#### build_status / runtime_status 与验证的关系（重要）

- `releases.build_status` / `runtime_status` 是**作者申报值**，服务端只在作者编辑时写入，**任何验证结果都不得改写它**。
- 平台验证事实存放在 `verifications`，通过 `v_release_verification` 视图对外暴露。
- 详情页必须并列展示两者。典型合法状态：

```
作者声明：可在 Xcode 10 构建
平台验证：Xcode 26.1 构建失败（2026-11-12）· 最近一次结果：失败 · 历史最高：无
```

「历史验证成功」与「最新环境验证失败」同时成立是**正常且预期的**，不是数据冲突。禁止把两者压成一个字段。

### 8.6 产物 `[P0]`

```sql
CREATE TABLE artifacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id  uuid NOT NULL REFERENCES releases(id) ON DELETE RESTRICT,
  kind        text NOT NULL CHECK (kind IN ('source','binary','resource','docs')),
  filename    text NOT NULL,
  mime        text NOT NULL DEFAULT 'application/octet-stream',
  bytes       bigint CHECK (bytes IS NULL OR bytes > 0), -- 纯外部分发可未知
  sha256      char(64),                                  -- 未核实可空；不得冒充已验证（PS-408）
  storage_key text,                                      -- 非空=平台托管；空=仅第三方分发
  storage_version_id text,                               -- 对象版本 ID，下载时固定到此版本
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, sha256),
  CONSTRAINT artifacts_platform_complete
    CHECK (storage_key IS NULL OR (bytes IS NOT NULL AND sha256 IS NOT NULL))
);

-- 第三方分发位置：与文件身份解耦。可增删改（换失效链接、加备用镜像），
-- 不因此创建新 Release；artifact 行本身仍不可变。
-- 平台托管渠道不写入本表，由 artifacts.storage_key 派生，避免同一事实两处存储。
CREATE TABLE artifact_locations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id     uuid NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  provider        text NOT NULL CHECK (provider IN
                    ('baidu','quark','aliyun_drive','google_drive','github','gitlab','gitee','official','other')),
  url             text NOT NULL,
  access_code     text,                        -- 提取码：仅鉴权后返回，绝不进公开 API
  size_bytes      bigint CHECK (size_bytes IS NULL OR size_bytes > 0),
  sha256          char(64),                    -- 能核实时才填
  expires_at      timestamptz,                 -- 链接有效期（网盘分享会过期）
  is_preferred    boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','unavailable','unknown')),
  last_checked_at timestamptz,
  note            text,                        -- 下载说明（分卷/解压密码/版本对应）
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (artifact_id, provider, url)
);
CREATE INDEX idx_artifact_locations_artifact ON artifact_locations (artifact_id);
CREATE UNIQUE INDEX uq_artifact_location_preferred
  ON artifact_locations (artifact_id) WHERE is_preferred;
```

**为什么大小/哈希可空**：几十 GB 的完整游戏工程全量上 OSS 成本过高，第三方网盘是现实分发手段。但「未核实」必须显式表达——`sha256` 为空时不得挂 `pass` 的验证记录（PS-408），发布校验也会阻断「既无平台对象又无可用渠道」的空壳产物（PS-407）。

**渠道与鉴权**：公开详情只返回 `providers`（渠道类型），链接与提取码只经 `POST /api/v1/downloads` 在权限校验通过后返回；`kind=platform` 走短时预签名，`kind=external` 返回分享链接 + 提取码。第三方链接签发后无法可靠撤销，故 P0 优先用于免费项目，付费内容建议私有 OSS（PS-409 warn）。

### 8.7 验证 `[P0，仅 L0/L1 落地]`

```sql
CREATE TABLE verifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id       uuid NOT NULL REFERENCES releases(id) ON DELETE RESTRICT,
  artifact_id      uuid REFERENCES artifacts(id),          -- 空 = 版本整体
  artifact_sha256  char(64),                               -- 冗余留证，防 artifact 行被误删
  kind             text NOT NULL
                     CHECK (kind IN ('static_scan','security_scan','dependency_scan','build','run')),
  result           text NOT NULL CHECK (result IN ('pass','fail','unknown','skipped')),
  environment      jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- {"os":"macOS 15.5","arch":"arm64","xcode":"26.1","swift":"6.2","node":"22.3","runner":"builder-01"}
  scope            jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- {"targets":["ios"],"steps":["clean","build"],"duration_ms":183000}
  evidence         jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- {"log":{"storage_key":"...","sha256":"..."},"screenshots":["media_id"],"summary":"..."}
  failure_summary  text,
  performer_type   text NOT NULL CHECK (performer_type IN ('author','admin','system','platform')),
  performer_id     uuid,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_verifications_release ON verifications (release_id, kind, created_at DESC);
```

**五种 kind 不可互相替代**：

| kind | 回答的问题 | 能否推出其他结论 |
|------|-----------|------------------|
| `static_scan` | 代码结构与文件清单是否异常（空壳、二进制混入、超大文件） | 否 |
| `security_scan` | 是否含恶意/可疑代码特征、硬编码密钥、危险权限 | 否 |
| `dependency_scan` | 依赖清单、许可证冲突、已知漏洞 | 否 |
| `build` | 在指定环境能否编译通过 | 否 |
| `run` | 在指定环境能否启动并到达主界面 | 否 |

禁止用一个 `level` 字段概括五种能力。L0–L3 是**展示层的派生标签**，不是存储值（见下图视图）。

```sql
CREATE VIEW v_release_verification AS
SELECT
  r.id AS release_id,
  (SELECT v.result FROM verifications v WHERE v.release_id = r.id AND v.kind='build'
     ORDER BY v.created_at DESC LIMIT 1)                                     AS latest_build_result,
  (SELECT v.created_at FROM verifications v WHERE v.release_id = r.id AND v.kind='build'
     ORDER BY v.created_at DESC LIMIT 1)                                     AS latest_build_at,
  (SELECT v.environment FROM verifications v WHERE v.release_id = r.id AND v.kind='build'
     ORDER BY v.created_at DESC LIMIT 1)                                     AS latest_build_env,
  (SELECT v.result FROM verifications v WHERE v.release_id = r.id AND v.kind='run'
     ORDER BY v.created_at DESC LIMIT 1)                                     AS latest_run_result,
  (SELECT jsonb_agg(DISTINCT v.environment)
     FROM verifications v
    WHERE v.release_id = r.id AND v.kind='build' AND v.result='pass')        AS build_pass_envs,
  (SELECT min(v.created_at) FROM verifications v
    WHERE v.release_id = r.id AND v.kind='build' AND v.result='pass')        AS first_build_pass_at,
  (SELECT v.result FROM verifications v WHERE v.release_id = r.id AND v.kind='security_scan'
     ORDER BY v.created_at DESC LIMIT 1)                                     AS latest_security_result,
  (SELECT count(*) FROM verifications v
    WHERE v.release_id = r.id AND v.kind='security_scan')                    AS security_scan_count,
  CASE
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id=r.id AND v.kind='run'   AND v.result='pass') THEN 'L3'
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id=r.id AND v.kind='build' AND v.result='pass') THEN 'L2'
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id=r.id AND v.performer_type='author')          THEN 'L1'
    ELSE 'L0'
  END                                                                         AS display_level,
  (now() - (SELECT max(v.created_at) FROM verifications v WHERE v.release_id=r.id))
    > make_interval(days => 180)                                              AS is_stale
FROM releases r;
```

> `display_level` 只用于排序与角标。详情页必须展开真实构成：`构建：Xcode 26.1 通过（2026-03）· 最新 Xcode 27 失败（2026-11）· 运行：未验证`。

### 8.8 授权 `[P0]`

```sql
CREATE TABLE licenses (                            -- 授权产品线（逻辑）
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text UNIQUE NOT NULL,                  -- 'std','commercial','team5','oss-mit'
  kind       text NOT NULL CHECK (kind IN ('personal','commercial','team','extended','open_source')),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE license_versions (                    -- 不可变条款版本
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id             uuid NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
  version                text NOT NULL,             -- '1.0'、'2026-11'
  seats                  int,
  resale_allowed         boolean NOT NULL DEFAULT false,
  redistribution_allowed boolean NOT NULL DEFAULT false,
  terms_hash             char(64) NOT NULL,         -- 条款全文哈希，防事后篡改
  published_at           timestamptz NOT NULL DEFAULT now(),
  is_current             boolean NOT NULL DEFAULT true,
  UNIQUE (license_id, version)
);
CREATE UNIQUE INDEX uq_license_current ON license_versions (license_id) WHERE is_current;

CREATE TABLE license_version_translations (
  license_version_id uuid NOT NULL REFERENCES license_versions(id) ON DELETE CASCADE,
  locale             text NOT NULL REFERENCES locales(code),
  name               text NOT NULL,
  summary_md         text NOT NULL,
  terms_md           text NOT NULL,
  PRIMARY KEY (license_version_id, locale)
);
```

规则：

- `license_versions` 发布后**整行不可变**（DB-16 触发器）。修条款 = 新版本 + 旧版本 `is_current=false`。
- 订单、权益必须指向 `license_version_id`，不能只指向 `licenses.id`。否则买家举证「我买的时候是允许商用的」时无法自证。
- 条款多语言，但 `terms_hash` 以**默认语言全文**为准；其他语言为参考译本，冲突时以默认语言为准（写进条款正文）。

### 8.9 提供物与价格 `[P0]`

```sql
CREATE TABLE offers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code              text NOT NULL,                 -- 'basic','full','commercial','repo'
  delivery_type     text NOT NULL
                      CHECK (delivery_type IN ('source','binary','demo','repository','license')),
  access_policy     text NOT NULL CHECK (access_policy IN ('public','login','purchase')),
  license_id        uuid REFERENCES licenses(id),
  external_url      text,                          -- demo / repository 必填
  grant_scope       text NOT NULL DEFAULT 'include_future'
                      CHECK (grant_scope IN ('single_release','all_releases','include_future')),
  is_active         boolean NOT NULL DEFAULT true,
  sort              int NOT NULL DEFAULT 100,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code),
  CONSTRAINT offer_purchase_needs_license
    CHECK (access_policy <> 'purchase' OR license_id IS NOT NULL),
  CONSTRAINT offer_external_needs_url
    CHECK (delivery_type NOT IN ('demo','repository') OR external_url IS NOT NULL)
);
CREATE INDEX idx_offers_project ON offers (project_id, is_active);

CREATE TABLE offer_prices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id         uuid NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  currency         char(3) NOT NULL CHECK (currency = upper(currency)),
  amount_minor     bigint NOT NULL CHECK (amount_minor >= 0),
  compare_at_minor bigint CHECK (compare_at_minor IS NULL OR compare_at_minor > amount_minor),
  is_active        boolean NOT NULL DEFAULT true,
  UNIQUE (offer_id, currency)
);

-- 交付清单：该 Offer 具体交付哪些产物。一个 Release 的产物可以分给多个 Offer
-- （免费基础版 / 付费完整版 / 独立素材包 / 试玩包），由本表显式登记。
CREATE TABLE offer_artifacts (
  offer_id    uuid NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  artifact_id uuid NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id, artifact_id)
);
CREATE INDEX idx_offer_artifacts_artifact ON offer_artifacts (artifact_id);
```

**`offer_artifacts` 是 P0 的必需品，不是可选项。** 没有它，「免费领取」与「付费下载」共用同一个 Release 时就无法区分交付范围，只能靠 `artifact.kind` 猜——猜错就是把付费文件送给免费用户。

规则：

- 可分发 Offer（`delivery_type IN ('source','binary')`）发布时**必须**有 ≥1 条交付记录（PS-214）。
- 交付记录里的产物必须属于**同一项目下的某个 Release**（触发器校验，DB-21）。
- 未登记到任何 Offer 的产物视为**内部分发物**（如编译中间产物），不对外提供，发布校验给出 warn（PS-216）。
- 交付清单变更**不影响已签发权益**——权益侧有独立快照（见 8.10）。

`grant_scope` 语义（签发时**快照**进 entitlement）：

| 值 | 含义 | 典型用途 |
|----|------|----------|
| `single_release` | 仅指定版本 | 卖「某版本源码」、历史项目打包 |
| `all_releases` | 该项目当前所有已发布版本 | 少数买断场景 |
| `include_future` | 含未来发布的新版本 | 常规源码销售（默认） |

> 「一次购买，含后续更新」与「仅含当前版本」是完全不同的商品承诺，商品页必须显式展示 `grant_scope`。

### 8.10 权益与下载 `[P0]`

```sql
CREATE TABLE entitlements (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id),
  project_id         uuid NOT NULL REFERENCES projects(id),
  offer_id           uuid NOT NULL REFERENCES offers(id),
  license_version_id uuid NOT NULL REFERENCES license_versions(id),
  order_item_id      uuid,                         -- P1 支付链路回填；免费为准空
  release_id         uuid REFERENCES releases(id), -- scope='single_release' 时必填
  scope              text NOT NULL
                       CHECK (scope IN ('single_release','all_releases','include_future')),
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  source             text NOT NULL CHECK (source IN ('free','purchase','grant','import')),
  granted_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz,
  revoked_at         timestamptz,
  revoke_reason      text,
  superseded_by      uuid REFERENCES entitlements(id),
  CONSTRAINT ent_scope_release CHECK (scope <> 'single_release' OR release_id IS NOT NULL)
);

-- 同一用户、同一 Offer、同一目标版本，只允许一条生效权益。
-- single_release 场景下 release_id 参与判重，因此「同一 Offer 的不同版本」可以分别获取；
-- 非 single_release 时 release_id 为 NULL，用哨兵值兜住，保证仍然唯一。
CREATE UNIQUE INDEX uq_entitlement_active
  ON entitlements (user_id, offer_id,
                   COALESCE(release_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status = 'active';

CREATE INDEX idx_entitlements_user ON entitlements (user_id, status);
CREATE INDEX idx_entitlements_project ON entitlements (project_id);

-- 权益文件清单快照：签发瞬间把「我当时有权下载哪些文件」固化下来。
-- 下载鉴权只认这张表，不再实时读 offer_artifacts——作者改交付清单不会追溯影响老买家。
CREATE TABLE entitlement_artifacts (
  entitlement_id uuid NOT NULL REFERENCES entitlements(id) ON DELETE CASCADE,
  artifact_id    uuid NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
  release_id     uuid NOT NULL REFERENCES releases(id),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entitlement_id, artifact_id)
);
CREATE INDEX idx_entitlement_artifacts_artifact ON entitlement_artifacts (artifact_id);
```

**撤销后重授的处理**（v0.1 的全量唯一约束会在此处报错，v0.2 修复，v0.3 细化到版本粒度）：

- 用**部分唯一索引**（仅 `status='active'` 生效），撤销后的历史行保留。
- 重新授予插入新行，旧行 `status='revoked'` + `superseded_by=<新 id>`。
- 审计链完整：谁在何时撤销、为什么、后来谁重新授予。

#### 8.10.1 授权范围语义（逐条写死，避免实现时各理解）

| 问题 | 结论 |
|------|------|
| `single_release` 的目标版本怎么指定 | `entitlements.release_id` 指向**领取/下单时选定的那个 Release**，必填（CHECK `ent_scope_release`）。该版本即使后来 `unlisted`，权益仍覆盖它 |
| `all_releases` 如何固定获取时的版本范围 | **快照**：签发事务内把当时该项目所有 `published` Release 的产物写入 `entitlement_artifacts`。之后新增的版本**不自动**纳入 |
| `include_future` 呢 | 签发时同样快照现有版本；**新版本发布时扇出追加**（见下），因此「未来版本」靠追加实现，而不是靠运行时动态判断 |
| 同一用户能否分别获取同一 Offer 的不同版本 | 能。唯一索引含 `release_id`，`single_release` 的 v1 与 v2 是两条独立权益 |
| Offer 后续改交付清单，会影响历史权益吗 | **不会**。历史权益以 `entitlement_artifacts` 为准；清单变更只影响后续签发 |
| 新增版本后老买家能否下到 | 仅当权益 `scope='include_future'`：发布事务里为所有该 Offer 的 active 权益**追加**新产物快照；`all_releases` / `single_release` 不追加 |

**扇出写入的边界**（P0 必须明确，否则发布会变慢）：

- 追加只发生在 **Release 发布**这一步，且只针对新 Release 被登记到交付清单的 Offer。
- 单次发布影响行数 = Σ(该 Offer 的 active 权益数)。P0 用户量下同步执行可接受；超过 1 万条时改为发布后异步补齐，并在权益详情页标注「新增版本正在同步」。
- 追加是幂等操作（`ON CONFLICT DO NOTHING`），重试不会产生重复行。

```sql
CREATE TABLE download_requests (
  id             bigserial PRIMARY KEY,
  entitlement_id uuid NOT NULL REFERENCES entitlements(id),
  project_id     uuid NOT NULL,
  release_id     uuid NOT NULL,
  artifact_id    uuid NOT NULL REFERENCES artifacts(id),
  user_id        uuid NOT NULL,
  requested_at   timestamptz NOT NULL DEFAULT now(),
  ip_hash        text NOT NULL,
  ua_hash        text,
  signed_url_ttl int
);
CREATE INDEX idx_download_requests_user ON download_requests (user_id, requested_at DESC);
CREATE INDEX idx_download_requests_artifact ON download_requests (artifact_id, requested_at DESC);
```

> **表名是刻意的**：`download_requests` 记录的是「签发了一次带时效的下载凭证」，**不等于用户真的下完了**。P0 没有可靠的回源信号（除非牺牲直连、改走应用层代理），因此：
> - 对外只说「下载请求次数」，不叫「下载量」，更不叫「下载完成率」；
> - 等接入 CDN/存储访问日志后再补 `download_completed` 口径，届时另建事实表，不篡改本表语义。
>
> P0 **不做**买家水印、不做动态改包。改包会破坏 `sha256` 内容寻址，等于自毁 P3 原则。泄露溯源靠「谁在什么时间请求了什么」的记录，不靠篡改产物。

### 8.11 交易 `[P1]`

结构给出但不建，避免 P0 任务被交易复杂度拖垮。

```sql
CREATE TABLE orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no        text UNIQUE NOT NULL,
  buyer_id        uuid NOT NULL REFERENCES users(id),
  status          text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','paid','closed','refunded','partially_refunded')),
  currency        char(3) NOT NULL,
  subtotal_minor  bigint NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor  bigint NOT NULL DEFAULT 0,
  tax_minor       bigint NOT NULL DEFAULT 0,
  total_minor     bigint NOT NULL CHECK (total_minor >= 0),
  provider        text NOT NULL DEFAULT 'none'
                    CHECK (provider IN ('wechat','alipay','stripe','manual','none')),
  region          char(2),
  locale          text,
  idempotency_key text UNIQUE NOT NULL,
  paid_at         timestamptz,
  closed_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT total_matches CHECK (total_minor = subtotal_minor - discount_minor + tax_minor)
);

CREATE TABLE order_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  project_id         uuid NOT NULL REFERENCES projects(id),
  offer_id           uuid NOT NULL REFERENCES offers(id),
  license_version_id uuid NOT NULL REFERENCES license_versions(id),
  grant_scope        text NOT NULL,
  unit_amount_minor  bigint NOT NULL CHECK (unit_amount_minor >= 0),
  quantity           int NOT NULL DEFAULT 1 CHECK (quantity = 1),
  title_snapshot     jsonb NOT NULL              -- {locale,title,license_name,terms_hash}
);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  provider        text NOT NULL,
  provider_ref    text,
  amount_minor    bigint NOT NULL,
  currency        char(3) NOT NULL,
  status          text NOT NULL CHECK (status IN ('created','succeeded','failed','refunded')),
  raw_event       jsonb,
  idempotency_key text UNIQUE NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref)
);

CREATE TABLE refunds (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  payment_id      uuid REFERENCES payments(id),
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  reason          text NOT NULL,
  status          text NOT NULL DEFAULT 'requested'
                    CHECK (status IN ('requested','approved','rejected','succeeded','failed')),
  provider_ref    text,
  idempotency_key text UNIQUE NOT NULL,
  decided_by      uuid REFERENCES admin_users(id),
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reconciliation_batches (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL,
  biz_date          date NOT NULL,
  status            text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','matched','diff','resolved')),
  tx_count          int NOT NULL DEFAULT 0,
  amount_minor      bigint NOT NULL DEFAULT 0,
  diff_count        int NOT NULL DEFAULT 0,
  diff_amount_minor bigint NOT NULL DEFAULT 0,
  report_key        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, biz_date)
);

CREATE TABLE disputes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   uuid NOT NULL REFERENCES orders(id),
  opened_by  uuid NOT NULL,
  type       text NOT NULL,
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','rejected')),
  detail     text,
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

### 8.12 社区 `[P1]`

```sql
CREATE TABLE reviews (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users(id),
  entitlement_id uuid REFERENCES entitlements(id),
  acquisition    text NOT NULL CHECK (acquisition IN ('free','purchased')),
  rating         smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body           text,
  locale         text REFERENCES locales(code),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','hidden')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);

CREATE TABLE favorites (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, project_id)
);
```

`reviews.acquisition` 用于评价区区分「免费获取」与「已购买」，避免免费用户与付费用户的评价混在一起失真。

### 8.13 运营与审计 `[P0]`

```sql
CREATE TABLE moderation_cases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type   text NOT NULL CHECK (target_type IN ('project','release','media','offer')),
  target_id     uuid NOT NULL,
  trigger       text NOT NULL,                    -- 'publish_review' | 'report' | 'rule_violation'
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','escalated')),
  assigned_to   uuid REFERENCES admin_users(id),
  decision_note text,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type text NOT NULL,
  target_id   uuid NOT NULL,
  reporter_id uuid,
  reason      text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','handled','dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  actor_type  text NOT NULL CHECK (actor_type IN ('admin','user','system')),
  actor_id    uuid,
  action      text NOT NULL,                      -- 'project.publish' / 'release.download_disabled'
  target_type text NOT NULL,
  target_id   uuid,
  before      jsonb,
  after       jsonb,
  ip_hash     text,
  request_id  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_target ON audit_logs (target_type, target_id, created_at DESC);

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES admin_users(id)
);
```

`settings` 关键键（P0 即用）：

| key | 默认值 | 用途 |
|-----|--------|------|
| `verification.stale_days` | `180` | 验证时效提示阈值（可配置，不否定历史） |
| `publish.require_security_scan` | `false` | 发布前是否要求安全扫描记录（P2 开启） |
| `download.signed_url_ttl` | `300` | 签名 URL 有效期（秒） |
| `upload.max_artifact_bytes` | `2147483648` | 单产物上限 2GB |

---

## 九、不可变性与一致性约束

| # | 约束 | 实现 | 不实现会怎样 |
|---|------|------|--------------|
| **DB-01** | `sealed=true` 的 release 下 artifacts 禁 INSERT/UPDATE/DELETE | 触发器 | 买到的东西可能被换包 |
| **DB-02** | `verifications` 只允许 INSERT | 触发器 | 验证记录可被静默改写 |
| **DB-03** | `sealed` 置真后不可回退 | 触发器 | 同上 |
| **DB-04** | `orders/payments/refunds` 禁 DELETE | 触发器 | 无法对账 |
| **DB-05** | `audit_logs` 禁 UPDATE/DELETE | 触发器 | 管理动作无法追责 |
| **DB-06** | `total_minor = subtotal - discount + tax` | CHECK | 金额口径漂移 |
| **DB-07** | 下单金额以服务端价格快照为准 | 服务层（锁行读值） | 客户端改价，直接资损 |
| **DB-08** | 同 `(user, offer)` 只允许一条 `active` 权益 | 部分唯一索引 | 重复发放、重复下载 |
| **DB-09** | 下载必须通过五元组校验链 | 服务层 + 短 TTL 签名 URL | 直链泄露、产物被转售 |
| **DB-10** | `published` 项目必须有 `default_locale` 完整翻译 | 发布校验 | 空壳项目上线 |
| **DB-11** | `access_policy='purchase'` 的 Offer 必须有 `amount_minor>0` 的价格行 | 触发器（跨表）+ 应用层先校验 | 付费商品无价 |
| **DB-12** | `demo`/`repository` 类型 Offer 必须有 `external_url` | CHECK | 空链接 |
| **DB-13** | 所有翻译表必须存在 `default_locale` 行 | 触发器 + 巡检 | 详情页空标题 |
| **DB-14** | `source`/`binary` 的 Offer 必须有 `license_id`（含免费） | CHECK（0003 迁移，NOT VALID 兼容存量） | 买家拿到文件却没有任何使用权界定 |
| **DB-15** | `scope='single_release'` 的权益必须有 `release_id` | CHECK | 权益范围不可判定 |
| **DB-16** | `license_versions` 发布后整行不可变 | 触发器 | 条款可被事后篡改 |
| **DB-17** | 对象存储 key 内容寻址且**禁止覆盖** | 存储桶策略（版本控制 + Object Lock + 写前检查） | 数据库没改，文件被换了 |
| **DB-18** | `projects.has_*` 缓存必须与 `offers` 一致 | 触发器双向维护 + 每日巡检 | 筛选结果与真实能力不符 |
| **DB-19** | `project_tags(source='derived')` 与已发布版本 `release_tags` 一致 | 触发器/作业 + 巡检 | 聚合筛选失真 |
| **DB-20** | `slug` 发布后不可变；变更走历史表 + 301 | 服务层（P2 建表） | 外链失效、SEO 归零 |
| **DB-21** | `offer_artifacts.artifact` 所属项目必须等于 `offer.project` | 触发器（跨表 join 校验） | 把 A 项目的文件挂到 B 项目的 Offer 上 |
| **DB-22** | 下载鉴权**只认** `entitlement_artifacts`，不得实时读 `offer_artifacts` | 服务层（唯一实现点）+ 单测 | 作者改清单即可追溯剥夺/扩大老买家权限 |
| **DB-23** | 下载签名必须固定 `artifacts.storage_version_id`（对象版本），不得按 key 取「当前版本」 | 服务层（presign 带 versionId） | 已发布对象被覆盖后，下载到不同内容 |
| **DB-24** | `projects.download_blocked=true` 时，该项目下**所有**下载请求一律拒绝（含已购） | 服务层 + 页面提示 + 审计 | 恶意代码/密钥泄漏无法立刻止血 |

> DB-01 / DB-02 / DB-05 / DB-16 四条是「信任体系」的物理边界。任何为了「运维方便」而绕过它们的方案（例如后台直接 UPDATE 的接口）都要否决。

### 9.1 对象存储不可变策略（不能只靠数据库）

数据库触发器管不住文件。三层防护：

1. **内容寻址 key**：`artifacts/<sha256[0:2]>/<sha256[2:4]>/<sha256>`。同一 key 必然同一内容，物理上不存在「覆盖成别的内容」这种合法操作。
2. **桶级版本控制 + Object Lock**（治理模式）：写入后不可覆盖、不可删除，保留期 ≥ 项目存档期。
3. **上传两阶段**：预签名 PUT 到 `_staging/<upload_id>` → 服务端流式校验 `sha256` 与大小 → `CopyObject` 到内容地址（`If-None-Match: *`）→ 删除暂存对象。**校验不通过的内容永远进不了正式 key 空间。**
4. **暂存对象不可被替换**（这是两阶段方案唯一的真实缺口，必须显式封堵）：
   - 暂存 key 含一次性随机 `upload_id`，预签名 URL 只能写这一个 key，有效期 1 小时；
   - 服务端算完哈希后，`CopyObject` 必须带 `x-amz-copy-source-if-match: <校验时的 ETag>`；ETag 变了说明对象在算哈希之后被换过，直接失败重传；
   - `CopyObject` 之后再对目标对象 `HEAD` 一次，核对 `x-amz-meta-sha256` 与大小；不一致则删除目标对象并拒绝落库；
   - 暂存桶开启生命周期 24h 自动清理，避免残留成为可写的「后门对象」。
5. **正式对象写入权限收窄**：应用运行身份只被授予 `_staging/*` 的 `PutObject`，以及 `artifacts/*` 的 `CopyObject` 目标权限；不授予 `artifacts/*` 的直接 `PutObject`。凭据泄漏时攻击者也无法直接往正式区写文件。
6. **下载固定对象版本**：落库时写入 `artifacts.storage_version_id`，签名时带 `versionId`。这样即便 key 被覆盖，历史权益仍拿到当初那一份；配合 Object Lock，被固定的版本不可删。（DB-23）

> 浏览器侧不执行任何上传内容：下载响应固定 `Content-Type: application/octet-stream` + `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`。源码包里可能是 `.html`、`.svg`，若按原类型内联渲染，就成了同源 XSS 的入口。

---

## 十、下载校验链（P0 核心逻辑，必须覆盖全部分支）

任一条件不满足即拒绝，对外统一 `403 DOWNLOAD_NOT_ALLOWED`（不暴露内部原因），日志记真实原因。

```
user → entitlement(status='active', expires_at 为空或 > now)
     → project.download_blocked = false                      (DB-24，一刀切止血)
     → artifact_id ∈ entitlement_artifacts(entitlement_id)    (DB-22，唯一判据)
          且该快照行的 release_id == artifact.release_id
     → release.download_status = 'enabled'
     → project.status IN ('published','delisted','archived')  (只影响可见性，不夺权益)
     → 签发：固定 artifacts.storage_version_id + TTL 300s
```

> **`scope` 不参与运行时判定。** 它只决定「签发时快照多大、发布时要不要追加」。一旦签发，谁是有效权益只看 `entitlement_artifacts`。
> 两套逻辑并存是这类系统最常见的 bug 源：一处按 scope 算、一处按清单算，迟早互相打脸。
>
> 这也直接回答「免费领取的权益不能下付费文件」：免费 Offer 的快照里根本不存在付费产物，鉴权时查不到即拒绝，与 `offer_artifacts` 事后怎么改无关。

补充规则：

| 情形 | 行为 |
|------|------|
| 项目 `delisted` | 未持有权益者 404；持有者仍可下载（`download_status` 未禁用时） |
| 项目 `archived` | 只读展示，下载仍按 `download_status` |
| `sales_status='suspended'` | 不影响下载，仅影响下单 |
| `release.status='unlisted'` | 只要该版本产物在快照内，仍可下载。`unlisted` 只影响它在版本列表里是否出现，不影响权益 |
| `download_status='disabled'` | 全部拒绝，提示「因安全原因暂停下载，请联系客服」 |
| `projects.download_blocked=true` | **全部拒绝**（含已购），页面显示项目级封禁原因；由 super 操作，必须写审计与恢复条件 |
| `expires_at` 过期 | 拒绝；`status` 由定时作业置 `expired`（读时不做写） |
| `artifacts.storage_version_id` 为空（历史数据） | 拒绝并告警：宁可下不了，也不下到不确定内容 |
| 对象存储返回 404（版本被删） | 500 + 告警 + 页面提示「文件暂时不可用」；不得回退到「按 key 取当前版本」 |
| `offers.is_active=false` | 不影响已签发权益 |

三类获取途径的访问策略（v0.1 缺失）：

| Offer 组合 | 需登录 | 需权益 | P0 是否开放 |
|-----------|:------:|:------:|:-----------:|
| `delivery_type='demo'/'repository'` + 任意 policy | 否 | 否 | 是（外链直跳） |
| `delivery_type='source'` + `access_policy='login'` | 是 | 是（免费签发） | 是（默认） |
| `delivery_type='source'` + `access_policy='purchase'` | 是 | 是（付费签发） | 否（P1） |
| `delivery_type='source'` + `access_policy='public'` | 否 | 否（匿名） | 否（字段已支持，运营开关控制，未来开放） |

---

## 十一、索引与查询路径

| 场景 | 查询 | 依赖 |
|------|------|------|
| 发现页（推荐/最新） | `status='published' ORDER BY is_featured DESC, published_at DESC` | `idx_projects_discover` |
| 免费可下载筛选 | `has_free_source AND status='published'` | `idx_projects_free` |
| 分类浏览 | `primary_category_id=? AND status='published'` | `idx_projects_category` |
| 标签筛选 | `project_tags` 反查 + 聚合 | `idx_project_tags_tag` |
| 关键词搜索 | `pg_trgm` on `title` + `tag_aliases` 命中 | `GIN (title gin_trgm_ops)` |
| 详情页版本列表 | `releases WHERE project_id=? AND status='published' ORDER BY released_at DESC` | `idx_releases_project` |
| 版本技术规格 | `release_tags` + `releases.toolchain` | 主键 |
| 验证事实 | `v_release_verification` | `idx_verifications_release` |
| Library | `entitlements WHERE user_id=? AND status='active'` | `idx_entitlements_user` |
| 下载鉴权 | entitlement → entitlement_artifacts → project/release 状态 | `idx_entitlement_artifacts_artifact` |
| Admin 待审 | `moderation_cases WHERE status='open'` | 状态索引 |

中文搜索 P0 口径：`pg_trgm` 模糊 + 标签别名 + 标题前缀，不做中文分词全文检索；`zhparser`/`pg_bigm` 列 P2。P0 项目量级（<1000）下 trgm 足够，且免去编译型扩展的部署负担。

---

### 11.1 成果搜索

2026-12-03 · 成果搜索沿用现有 PostgreSQL 字段、分类与词表。列表只搜索已发布且未删除的项目，技术标签包含项目标签及公开版本的标签。项目文本和分类、标签名称采用请求语言，缺项回退到项目默认语言；标签别名使用请求语言、项目默认语言或无语言的别名。

按空白拆分查询词，所有词都应命中。排序依次为完整标题匹配、标题包含全部词、简介或分类及标签覆盖全部词、全部词在项目文本与关键词中命中。各级内沿用精选与发布时间排序，并用项目 ID 稳定分页。详细描述和已实现功能用于补足匹配。本次沿用现有表、索引、筛选条件和对外字段。

## 十二、P0 落地范围（防止提前建设）

| 建 | 不建（仅文档预留） |
|----|--------------------|
| users / admin_users / locales | 多卖家、结算、分账 |
| categories / tags / aliases + 翻译 | 卖家后台 |
| projects / translations / tags / stats / media | 构建机、build_jobs、沙箱 |
| releases / translations / release_tags / artifacts | 自动安全扫描流水线 |
| verifications（仅 author_attest） | L2/L3 平台验证 |
| licenses / license_versions | 订阅、席位管理、试用期 |
| offers / offer_prices | 促销、优惠券、团购 |
| entitlements / downloads | 水印、动态改包 |
| moderation_cases / reports / audit_logs / settings | 工单、客服系统、信用体系 |
| — | orders / payments / refunds / 对账 / 评价 / 收藏 |

`[P1]/[P2]` 表结构写在这里的作用：让 P0 的字段（如 `entitlements.order_item_id`、`order_items.license_version_id`）现在就指向正确粒度，避免 P1 迁移时重建表。

---

## 十三、待定问题

| # | 问题 | 建议 |
|---|------|------|
| Q1 | `environment` 标签是否需要独立 UI 筛选（如「支持 Xcode 26」）？ | P1 再开筛选，P0 仅详情页展示 |
| Q2 | 同一 release 是否允许多个 `source` 产物（分卷包）？ | 允许，但只有一个 `is_primary`，下载页全列出 |
| Q3 | 同币种多档价格（首销价/标准价）是否支持？ | P0 不支持，避免价格歧义 |
| Q4 | `project_stats` 由谁维护？ | P0 定时聚合（5 分钟），避免写放大 |
| Q5 | `slug` 变更的 301 表是否 P0 建？ | 不建，P2；P0 仅承诺「发布后不改」 |
| Q6 | 项目 `archived` 后能否恢复？ | 允许 `archived → delisted`，super 操作并留审计 |

---

## 附录 A：与 PROJECT_STANDARD 的编号对应

| 规则域 | 数据模型 | 发布规范 |
|--------|----------|----------|
| 项目形态与属性 | `projects.maturity/maintenance_status/development_method/source_origin` | PS-1xx |
| 版本与产物 | `releases` / `artifacts` | PS-2xx |
| 验证 | `verifications` / `v_release_verification` | PS-3xx |
| 授权与定价 | `licenses` / `license_versions` / `offers` / `offer_prices` | PS-4xx（商业化域） |
| 媒体资料 | `media.purpose` / `project_forms` | PS-5xx |
| 合规红线 | `source_origin` / `license_note` / `moderation_cases` | PS-6xx |
| 流程与审计 | `moderation_cases` / `audit_logs` | PS-7xx |

## 附录 B：v0.2 对 v0.1 的修正清单

| 问题 | v0.1 | v0.2 |
|------|------|------|
| 项目类型互斥 | `projects.kind` 四态 | 删除，改 Offer 组合 |
| 单一定价 | 隐含在项目上 | `offers` + `offer_prices`（按币种成行） |
| 开发方式与权属混用 | `source_origin` 含 `ai_assisted` | `development_method` 独立枚举 |
| 技术属性只在项目级 | `project_tags` | `release_tags` 权威 + `project_tags` 聚合 |
| 媒体无用途区分 | `kind` 仅 image/video | 新增 `purpose` + `release_id` 关联 |
| 验证压成一个等级 | `releases.verification_level` 存储 | 删除列；五类 kind + 视图派生 `display_level` |
| 条款可漂移 | `licenses.terms_version` 文本 | `license_versions` 整行不可变 + `terms_hash` |
| 权益重授报错 | 全量唯一约束 | 部分唯一索引（仅 active） |
| 授权范围不明 | 未建模 | `scope` + `release_id` |
| 生命周期混为一谈 | 仅 `status` | `status` / `sales_status` / `release.status` / `download_status` 四开关 |
| 存储不可变只靠 DB | 触发器 | 内容寻址 + Object Lock + 两阶段上传 |
| 编号混乱 | PS-01~36 无分层 | PS-1xx~7xx 按域分层，与 DB-xx 对应 |

> 本方案为产品与工程设计参考，具体实施请结合公司合规与法务要求确认。
