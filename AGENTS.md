# AGENTS.md

面向在本仓库工作的 AI Agent 与人类协作者。**规则不是建议，违反即返工。**

## 一、开工前必读（按序）

1. `README.md` — 品牌、命名、结构、当前阶段
2. `docs/DATA_MODEL.md` — 数据模型是上游事实源
3. `docs/PROJECT_STANDARD.md` — 业务真实性与校验规则（PS-xx）
4. `contracts/openapi.yaml` — 接口契约（存在时）

文档与代码冲突时：**以文档为准，改代码；若文档确实过时，先改文档再改代码，并在变更记录留痕。** 不允许「代码这么写所以文档错了」的静默漂移。

## 二、契约与生成物

| 规则 | 说明 |
|------|------|
| 契约先行 | 任何接口变更顺序：`openapi.yaml` → 生成 `packages/api-client` → 服务端实现 → 前端调用。反向顺序禁止 |
| 生成物禁手改 | `packages/api-client/**`、`internal/**/db/**`（sqlc 输出）均为生成物，改它们等于下次生成时自动丢失。需要新逻辑，改契约或改 `.sql` |
| 生成物入库 | 生成物提交进仓库（便于 code review 与离线构建），但必须在文件头保留 `Code generated ... DO NOT EDIT` |
| 单一命令入口 | 一切操作走 `Makefile`：`make dev` / `make gen` / `make migrate-up` / `make test` / `make lint`。不要在文档里写裸命令，也不要让 Agent 猜命令 |

## 三、数据库与迁移

1. 迁移**单向**：只能追加新迁移文件，禁止修改已提交的历史迁移（改历史 = 环境间 schema 不一致）。
2. 命名：`migrations/0001_init.sql`、`0002_add_offers.sql`，Goose 格式。
3. 破坏性变更（删列、改类型）必须两步走：加新列 → 双写 → 回填 → 删旧列，跨两个版本。
4. 不可变约束（`DATA_MODEL` 第九章 DB-01~DB-24）必须由**触发器**实现，不得只用应用层校验。
5. 金额一律 `bigint` + `_minor`；时间一律 `timestamptz` UTC。禁止 `float` 参与金额计算。

## 四、业务红线（不可为达成需求而妥协）

1. 已 `sealed` 版本的产物不可变更；改包必须发新版本（DB-01/DB-03）。
2. `verifications` 只增不改不删；验证等级由记录派生，后台不提供「设为已验证」入口（DB-02 / PS-304）。
3. 五种验证能力（静态/安全/依赖/构建/运行）不得互相推导（PS-301）。
4. 下载必须走校验链：`entitlement_artifacts` 快照命中 + 项目/版本/封禁开关通过，签发 ≤5 分钟且**固定 `storage_version_id`** 的 URL；禁止拼接公网直链（DB-09 / DB-22 / DB-23）。
5. **项目形态是能力组合，不是枚举类型**：不得重新引入 `project.kind` 之类的互斥字段；新增能力用新增 `offers` 表达。
6. 项目发布前必须通过 PS 阻断项；**不得为了让流程跑通而放宽校验**。规则确实不合理就改文档并说明理由，不要偷偷改代码（PS-701）。
7. 新增查询必须走 sqlc：查询写 `internal/db/query/<module>.sql`，生成物入库；不得在 service 内新增手写 SQL。迁移计划见 `docs/SQLC_MIGRATION.md`。
8. 未知信息留空并标注「待补充」，禁止编造版本号、编译状态、下载量、用户评价。
9. **P0 只建 `[P0]` 表、只做 `[P0]` 接口**（见 DATA_MODEL 第十二章）。不要顺手把交易、构建机、审核流一并落地。
10. 「下架 / 停售 / 版本下架 / 禁止下载」是四个独立开关，任何实现不得合并（PS-430）。

## 五、多语言

1. 文案不硬编码在组件里；Web/Admin 用资源文件，服务端返回翻译表内容。
2. 新增用户可见字符串必须同时提供 `zh-Hans` 与 `en`。
3. 响应必须携带实际 `locale` 与 `is_fallback`；前端遇到 fallback 必须提示，不得静默冒充。
4. 机翻内容标 `is_machine_translated=true`。

## 六、代码约定

| 项 | 约定 |
|----|------|
| 目录 | `objc-web/`、`objc-server/`、`objc-admin/`、`packages/`、`contracts/`、`deploy/`、`docs/`；**目录名与工程名必须一致**，不写 `web/`、`server/` 这类短名 |
| Go | 模块边界对应 `internal/<module>`，跨模块只经 service 接口调用，禁止直接读别的模块的表 |
| Go 错误 | 用 `fmt.Errorf("...: %w", err)` 包装；对外错误码集中在 `internal/apierr` |
| TS | `strict: true`；类型来自 `api-client`，禁止手写一份 DTO |
| 测试 | 资金与权限逻辑必须有单测；纯 UI 不强制。`make test` 必须本地可通过 |
| 日志 | 结构化，禁止打印 Token、密码、邮箱明文、IP 明文（用 hash） |
| 注释 | 解释「为什么」，不解释「是什么」 |

## 七、提交与评审

1. Commit message 由维护者撰写；Agent 只准备草案，格式：`<scope>: <简述>`，无 emoji，≤ 72 字符标题。
2. 一次提交只做一件事；跨端改动可以一次提交，但必须在描述里列出三端落点。
3. 禁止 `--no-verify`、禁止跳过 hook。hook 失败就修根因。
4. 不在同一 tag 下混放「过期文档」与「新代码」；文档更新单独提交。

## 八、给 Agent 的工作方式

- 改动前先声明：要改哪些文件、为什么、影响哪一端。
- 不确定的产品决策**不要自己拍**：列出选项 + 推荐 + 代价，交回维护者。
- 大改动先出方案（文件级清单），确认后再落地。
- 完成后必须自检：`make lint && make test`（存在时），并在回复里给出实际执行结果，不要只说「已完成」。
