# SQLC_MIGRATION.md — 数据访问迁移计划

| 项目 | 内容 |
|------|------|
| 版本 | v0.1 |
| 日期 | 2026-12-01 |
| 状态 | 已决策，分阶段执行 |
| 适用范围 | `objc-server` 全部 PostgreSQL 查询 |

## 1. 当前事实

- 项目列表的搜索分页与摘要已由 `objc-server/sqlc.yaml` 生成，服务端使用仓库内提交的 pgx 查询。
- 其余 `catalog` 查询及 `admin`、`library`、`identity`、`publishcheck` 保持现有参数化 SQL。
- 手写 SQL 已通过 20 项真实 PostgreSQL + MinIO 集成测试，P0 功能可用。
- 结论：**不立即整体重写**，但**不允许长期维持两套数据访问体系**。

## 2. 决策

采用「冻结新增 + 分模块迁移」，不做一次性大爆炸迁移。

1. 从本文件生效起，**新增业务查询不再写进 service 内的字符串 SQL**。
2. 新查询统一放 `objc-server/internal/db/query/<module>.sql`，由 sqlc 生成。
3. 迁移脚本仍由 Goose 管理，sqlc 只读 `migrations/` 推导 schema，不接管迁移。
4. 事务边界保留在 service 层；sqlc 生成 `Queries` 后通过 `WithTx` 复用同一 `pgx.Tx`。
5. 每个查询只迁移一次：同一提交内删除对应手写 SQL，禁止新旧两套并行长期存在。
6. 迁移期间 service 对外签名不变，前端与 e2e 不受影响。

## 3. 分阶段计划

### Phase 0 — 冻结

- 本文件与 `AGENTS.md` 同步规则：新增查询必须走 sqlc。
- 现有手写查询标记为遗留，不因迁移而改变行为。
- 不引入 sqlc 运行时依赖；仅增加生成工具链。

### Phase 1 — `catalog` 读路径（已启动）

迁移范围：

- `List` 的成果搜索、多维筛选、分页及摘要主要查询已迁移
- `Get` / `PreviewByID` 详情
- `loadMedia`、`loadOffers`、`loadReleases`、`loadTags`
- `Categories`、`Tags`

要点：

- 动态 `IN` 条件使用 `sqlc.narg` / `sqlc.slice`，保持与现有 `cardinality(...)=0` 语义一致。
- 不改返回 JSON 结构与 i18n 回退逻辑。
- 以现有 20 项 e2e 作为回归门槛。

### Phase 2 — `library` 与 `admin`

先读后写：

1. `library`：Library 列表、权益快照读取、下载目标读取。
2. `admin`：项目详情、版本、媒体、Offer、产物、验证记录读取。
3. `admin` 写入：Create/Update、Offer、媒体排序、发布校验。
4. 保持 `FOR UPDATE`、审计日志、事务原子性；sqlc 只生成语句，不生成业务事务。

### Phase 3 — `identity`、`publishcheck` 与收尾

- `identity`：用户/管理员查询、会话读取。
- `publishcheck`：规则读取查询。
- 清除 service 内残留 SQL 字符串。
- 增加 CI 检查：除 `internal/db` 与 `migrations` 外，不允许新增 `pool.Query/QueryRow/Exec` 原始 SQL 字符串。

## 4. 完成标准

- `sqlc generate` 可重复、生成物入库且 CI diff 为空。
- `objc-server/internal/**` 内不再有业务 SQL 字符串（迁移与明确的运维脚本除外）。
- 20 项 e2e 全绿，接口契约不变。
- 新查询 code review 只审查 `.sql`，不再出现「应用层拼 SQL」。

## 5. 为什么不在 Public Beta 前整体迁移

- 当前首要是真实项目内容与运营闭环，整体重写会引入无收益回归风险。
- 手写 SQL 已经过真实数据库与并发/权限测试，不是未验证代码。
- 真正需要立刻解决的是**阻止新增双轨**；迁移按模块推进，风险可控。

## 6. 执行记录

| 日期 | 阶段 | 结果 |
|------|------|------|
| 2026-12-01 | Phase 0 | 完成决策与规则冻结；尚未引入 sqlc 配置 |
| 2026-12-03 | Phase 1 | 成果搜索随项目列表查询迁移。用固定版本 sqlc v1.29.0 执行 `make sqlc-gen`，其余查询留待分批迁移。 |
