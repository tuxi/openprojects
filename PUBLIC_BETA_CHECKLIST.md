# PUBLIC_BETA_CHECKLIST.md

> 目标：objc.com 作为一个真实可访问、拥有真实项目、可免费获取源码的软件项目平台上线。
> 本清单独立于功能开发清单；**任何一项未确认，不宣称 Public Beta 就绪**。

| 项目 | 状态 |
|------|------|
| 版本 | v0.1 |
| 日期 | 2026-12-01 |
| 当前阶段 | 本地验收完成，生产部署未开始 |
| 结论 | **未达到上线条件** |

---

## 1. 生产部署与环境变量

- [ ] 生产 PostgreSQL 独立实例/独立库，版本与迁移一致（PostgreSQL 16）
- [ ] 生产对象存储独立 bucket，开启版本控制；不使用本地 MinIO 默认凭据
- [ ] `objc-server` 使用不可变镜像/二进制部署，启动自动迁移已验证
- [ ] Web/Admin 生产构建产物与镜像一致；不跑 `next dev` / `vite dev`
- [ ] 反向代理只暴露 80/443；PostgreSQL、MinIO、Admin 不直接暴露公网
- [ ] `OBJC_ADDR`、`OBJC_DATABASE_URL`、`OBJC_SESSION_SECRET`、S3 凭据由密钥管理注入
- [ ] `OBJC_DEFAULT_LOCALE`、`OBJC_SECURE_COOKIES=true`、`OBJC_ADMIN_*` 已按生产设置
- [ ] 备份/回滚方案在上线前演练（见第 7 节）

## 2. 密钥与默认账号

- [ ] 删除/停用默认 `admin@objc.local`；生产管理员使用强密码
- [ ] `OBJC_SESSION_SECRET` 为随机 32+ 字节，未提交到仓库
- [ ] S3 AccessKey/Secret 最小权限；不沿用 `minioadmin`
- [ ] 仓库历史、构建日志、错误响应中无 Token/密码/密钥泄漏
- [ ] 会话 Cookie：`HttpOnly`、`Secure`、`SameSite` 配置正确
- [ ] 管理端登录失败限流；无 MFA 时明确风险接受人

## 3. HTTPS、Cookie、认证与访问权限

- [ ] 全站 HTTPS，HTTP 301 到 HTTPS；HSTS 策略确认
- [ ] 前台/后台 Cookie 分离（`objc_session` / `objc_admin`）验证
- [ ] 未登录访问 Admin、领取、Library、下载均被正确拒绝
- [ ] 管理员角色最小权限；P0 单 super 账号的风险已记录
- [ ] 退出登录使服务端会话失效，不只清 Cookie
- [ ] CSRF/跨站请求策略核对；SameSite 与 API 同源部署一致

## 4. 草稿预览安全

- [ ] 预览 token 30 分钟过期、单次/限次使用策略确认
- [ ] 未持 token 访问预览返回 404，不泄漏项目存在性
- [ ] 预览页 `noindex`；不被 sitemap/搜索引擎收录
- [ ] 草稿媒体只在带有效 `?pv=token` 时可读
- [ ] 预览 token 不写入日志、Referer 或第三方分析
- [ ] 预览与线上详情共用渲染组件，避免两套模板泄露差异

## 5. 文件上传、下载与对象存储权限

- [ ] 上传预签名 URL 短时有效，限制 purpose/project/size/sha256
- [ ] 服务端重算 SHA256，拒绝客户端声明不一致的文件
- [ ] 暂存对象校验 ETag，避免上传后被替换
- [ ] 下载必须经过权益 + 项目/版本/产物五元组检查
- [ ] 签名 URL 固定 `versionId`，强制 `attachment`，短时有效
- [ ] 已封存版本产物不可增删改（DB-01）
- [ ] 对象存储 bucket 不公开；CORS 仅允许必要来源
- [ ] 恶意文件类型/大小/压缩炸弹策略确认（MIME、扩展名、解压上限）
- [ ] 草稿产物删除会做引用检查、对象版本清理、审计

## 6. 恶意文件与侵权内容处置

- [ ] 建立举报/下架/紧急封禁入口与责任人
- [ ] `block-downloads`、`delist`、`sales_status`、`release download_status` 四开关语义确认
- [ ] 已领取权益在紧急封禁后的行为符合公告与法务意见
- [ ] 侵权投诉处理时限、证据留存、申诉通道确认
- [ ] 项目授权/源码权属字段必填规则与抽查机制
- [ ] 安全事件联系人、对外公告模板准备

## 7. PostgreSQL 与对象存储备份恢复演练

> 演练工具：`scripts/backup.sh` / `scripts/restore.sh`，操作步骤见 `docs/DEPLOY.md` 第 3 节。
>
> **2026-12-02 预发演练记录（结构级，未勾选完成）**：备份集
> `/var/backups/openprojects/20261202-100726`，恢复库 40 张公开表、对象 0 个、
> RTO 3s，脚本 PASSED。因平台尚无真实内容，本次**未覆盖真实文件哈希校验**；
> 首批真实项目入库后须用含对象的备份集复演，方可勾选本节完成项。
>
> **2026-12-02 阿里云正式预发演练记录（结构级，未勾选完成）**：服务器
> `39.106.136.185`（华北2，Ubuntu 24.04），备份集
> `/var/backups/openprojects/20261202-123607`，恢复库 40 张公开表、对象 0 个、
> sha256 全匹配、RTO 5s，脚本 PASSED。已配置每日 03:00 crontab 备份（保留 14 天）。
> 仍因平台无真实内容未覆盖对象哈希校验；首批真实项目入库后须复演方可勾选完成项。
> 注意：当前备份仅落本机目录，异地副本待 OSS 建好后补齐（方案 A 已知边界）。
>
> **2026-12-03 OSS 切换后备份记录（结构级，未勾选完成）**：备份集
> `/var/backups/openprojects/20261203-002539`，db.dump 120K，异地副本已上传
> `objc-backup/db/20261203-002539/`（OSS 模式不再本机 mirror 对象）。
> server 日志确认 `storage ready` 走内网 endpoint；前台真实链路 3 个产物，
> 预签名 URL host 为 `digits.oss-cn-beijing.aliyuncs.com` 且下载 SHA256 匹配。
> 对象恢复演练仍未执行，待首批真实内容后补齐再勾选完成项。
>
> **2026-12-03 完整恢复演练（数据库 + OSS 对象哈希，同机独立库）**：服务器
> `39.106.136.185`，备份集 `/var/backups/openprojects/20261203-005021`（RPO≈3 分钟），
> 恢复到独立库 `objc_restore_check`：41 张公开表、3 条 artifact 记录、RTO 4–5s。
> 从恢复库导出 `storage_key/version_id/sha256/bytes`，按 versionId 逐个回读 OSS
> 对象，3/3 哈希与大小全部匹配（脚本输出 `OBJECTS ok=3 bad=0`）。
> 失败项与修复：`mc alias set` 的随机 bucket 探测在 OSS 上 DNS 失败，已改为预写
> mc 配置 + virtual-host 风格；`internal` Docker 网络无外部 DNS，校验容器改用默认网络。
> 仍未覆盖：独立主机恢复、bucket 重建、备份加密；因此本节完成项保持未勾选。

- [ ] PostgreSQL 每日全量 + WAL/增量备份；保留周期明确
- [ ] 对象存储版本控制 + 生命周期/跨区域备份策略
- [ ] 在独立环境完成一次真实恢复：数据库 + bucket + 下载哈希校验
- [ ] 恢复演练记录时间、RPO/RTO、失败项与修复
- [ ] 备份加密、访问控制、恢复密钥分离
- [ ] **未完成真实恢复演练前，不上线**

## 8. 日志、监控、限流与健康检查

- [ ] `/healthz`、`/readyz` 接入探针；数据库/对象存储故障可观测
- [ ] 结构化日志集中收集；不记录密码/Token/邮箱明文/IP 明文
- [ ] 5xx、登录失败、发布失败、下载拒绝、存储错误有告警
- [ ] 管理端登录、领取、下载、上传有限流
- [ ] 数据库连接池、磁盘、对象存储容量告警
- [ ] 审计日志可检索；保留周期符合合规要求
- [ ] 故障演练：数据库不可用、对象存储不可用、磁盘满

## 9. SEO、sitemap、robots

- [ ] 公开项目详情可被索引；草稿/预览/登录/Library 不被索引
- [ ] `sitemap.xml` 只包含已发布、可公开访问的项目
- [ ] `robots.txt` 不误屏蔽静态资源与公开详情
- [ ] canonical、hreflang（zh-Hans/en）、Open Graph 基础信息
- [ ] 404/410 语义正确；下架项目不返回 200
- [ ] 生产域名、证书、DNS 与重定向验证

## 10. 隐私政策、用户协议、项目授权与合规

- [ ] 隐私政策：收集字段、用途、Cookie、第三方、保留期、删除方式
- [ ] 用户协议：账号、禁止行为、免责、终止、争议解决
- [ ] 项目授权模板经法务确认；转售/再分发/商业使用边界明确
- [ ] ICP/公安备案等适用资质确认（按部署地区）
- [ ] 未成年人、跨境数据、日志留存等适用条款确认
- [ ] 版权/侵权投诉通道与隐私请求通道上线

---

## 本地已验证（非生产）

| 项 | 证据 |
|----|------|
| 独立测试库/对象存储 | `objc_test` + 独立 MinIO，`make test-infra-up` |
| 破坏性操作安全闸门 | 非 `_test` 库拒绝；缺环境变量直接失败 |
| Go 集成测试 | 20 项真实 PostgreSQL + MinIO e2e |
| 跨端浏览器链路 | Playwright：Admin 建项目 → 发布 → Web 搜索 → 注册领取 → 下载 SHA256 一致 |
| 契约一致性 | `make api-check`：生成物一致 + 47 个路由对应 |
| 真实项目 | ClientToolProtocol 已导入持久开发库，测试 reset 不影响 |

## 上线前必须完成（阻断）

1. 第 7 节真实备份恢复演练。
2. 第 10 节法务/隐私/授权确认。
3. 第 2 节默认账号与密钥整改。
4. 第 3/4/5 节生产 HTTPS、Cookie、预览、对象存储权限复核。
5. GitHub Actions 在远程仓库实际跑绿（当前仅本地等价验证）。
