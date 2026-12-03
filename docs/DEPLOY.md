# DEPLOY.md — 生产/预发部署 Runbook

> 目标：在一台已有系统 nginx（承载其他业务）的云服务器上部署 objc.com 预发
> （staging）环境，并完成 PUBLIC_BETA_CHECKLIST 第 7 节备份恢复演练。
> 生产上线阻断项见 `PUBLIC_BETA_CHECKLIST.md`，本文只覆盖部署与演练操作。

## 0. 前置条件

| 项 | 要求 |
|----|------|
| 服务器 | Ubuntu 24.04 + Docker ≥ 24 + compose 插件；系统 nginx 占用 80/443 |
| 域名 | `staging.objc.com` / `admin-staging.objc.com` A 记录指向服务器 IP |
| ICP 备案 | 备案绑定「域名 + 接入商」：域名在阿里云备案而服务器在腾讯云时，腾讯云会拦截 HTTP-01 验证并返回 DNSPod 拦截页。需完成接入备案或改用备案所属云厂商的服务器 |
| 防火墙 | 安全组只放行 22 / 80 / 443；其余端口一律不放行 |
| 代码 | `git clone` 本仓库到 `/opt/openprojects`（或 rsync，不含 node_modules） |

**对象存储（S3 兼容）**：开发/测试用 MinIO；生产用阿里云 OSS。切换只需在
`.env.prod` 设置 `OBJC_S3_*`（见模板），代码无需改动，但有三点必须注意：

1. **双 endpoint**：`OBJC_S3_ENDPOINT` 用内网（`oss-cn-beijing-internal.aliyuncs.com`）
   跑数据面免流量；`OBJC_S3_PUBLIC_ENDPOINT` 用公网（`oss-cn-beijing.aliyuncs.com`）
   生成预签名 URL，否则浏览器打不开下载链接。
2. **版本控制**：OSS bucket 必须预先开启「版本控制」（下载固定 versionId 的前提）；
   server 启动会尝试 `EnableVersioning`，失败仅告警，但下载会 fail-closed。
3. **权限**：RAM 用户需 `oss:PutObject/GetObject/GetObjectVersion/PutBucketVersioning`
   等权限；bucket 保持私有，下载仍走 entitlement 校验 + 短时预签名。

## 1. 配置

```bash
cd /opt/openprojects
cp deploy/.env.prod.example deploy/.env.prod
```

必填项（缺一项 compose 启动即失败，不带默认值上线）：

- 两个域名（供 nginx 模板与证书使用）
- `POSTGRES_PASSWORD` / `OBJC_ADMIN_PASSWORD`：强密码
  （`openssl rand -base64 24 | tr -d '/+='`）
- MinIO 模式：`MINIO_ROOT_PASSWORD`；OSS 模式：`OBJC_S3_ACCESS_KEY` / `OBJC_S3_SECRET_KEY`
- `OBJC_SESSION_SECRET`：`openssl rand -hex 32`

`deploy/.env.prod` 含真实密钥，已在 `.gitignore`（`.env.*`）中排除，严禁提交。

## 2. 启动编排

```bash
COMPOSE_PARALLEL_LIMIT=1 make prod-up   # 内存有限，串行构建
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod ps
```

- web 绑定服务器**内网 IP**（`PROD_BIND_IP`）的 `13000`，admin 绑定 `13001`，
  不暴露公网；Docker 禁用 userland-proxy 时 127.0.0.1 发布端口不可用，且
  `internal: true` 网络上端口映射不生效——故采用 `internal`（DB/存储/server）
  + `frontend`（web/admin，server 双网接入）双网络结构
- Postgres / MinIO 仅内网，无公网端口
- server 自动执行迁移、创建 bucket 并开启版本控制
- `.env.prod` 由脚本 `source`，**含空格的值必须加引号**（如 `OBJC_ADMIN_NAME`）
- 前端镜像构建上下文为仓库根（Dockerfile 需要 `packages/api-client`）；
  Go 基础镜像固定 `golang:1.26-alpine` 并用 `goproxy.cn` 拉模块（国内服务器）

## 3. 系统 nginx + certbot（80/443 由它终结）

先签证书（利用现有 nginx 的默认 webroot 完成 HTTP-01 挑战）：

```bash
sudo mkdir -p /var/www/html/.well-known/acme-challenge
sudo certbot certonly --webroot -w /var/www/html -d staging.objc.com --email <邮箱> --agree-tos -n
sudo certbot certonly --webroot -w /var/www/html -d admin-staging.objc.com --email <邮箱> --agree-tos -n
```

再安装站点模板（**不改动其他业务的站点配置**）：

```bash
sudo cp deploy/nginx/staging.objc.com.conf /etc/nginx/sites-available/
sudo cp deploy/nginx/admin-staging.objc.com.conf /etc/nginx/sites-available/
sudo ln -sf ../sites-available/staging.objc.com /etc/nginx/sites-enabled/
sudo ln -sf ../sites-available/admin-staging.objc.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

回滚：删除两个 sites-enabled 软链并 reload nginx 即可，不影响其他业务。

## 4. 验证

```bash
curl -s https://staging.objc.com/zh-Hans -o /dev/null -w '%{http_code}\n'          # 200
curl -sI https://staging.objc.com | grep -i strict                                # HSTS
curl -s https://admin-staging.objc.com -o /dev/null -w '%{http_code}\n'            # 200
curl -sI https://admin-staging.objc.com | grep -i 'x-robots-tag'                   # noindex
curl -sI http://staging.objc.com | head -1                                        # 301
```

- 用 `OBJC_ADMIN_EMAIL/PASSWORD` 登录后台，**首次登录后立即修改密码**
- 上传/下载已走对象存储：后台建项目并上传产物 → 发布 → 前台注册领取 → 下载，
  校验预签名 URL 的 host 为 `OBJC_S3_PUBLIC_ENDPOINT` 且文件 SHA256 与产物记录一致。
  第三方渠道另验：后台登记链接 → 公开详情只出现 provider → 鉴权下载才返回链接与提取码。
- `server` 启动日志应包含 `storage ready`，其 `endpoint` 为内网 endpoint（OSS 模式）

## 5. 备份与恢复演练（清单第 7 节阻断项）

```bash
make backup    # /var/backups/openprojects/<ts>/：db.dump + 清单（MinIO 模式另含 objects/）
cd deploy && BACKUP_SET=/var/backups/openprojects/<ts> ../scripts/restore.sh
```

- **MinIO 模式**：备份含 `objects/` 镜像，恢复演练逐文件核对 SHA256。
- **OSS 模式**：对象已在云端持久化，不再 mirror 到本机；恢复演练从独立库导出
  `storage_key / version_id / sha256 / bytes`，按 versionId 逐个回读 OSS 对象并核对
  哈希与大小（只读业务 bucket，不复制数据）。
- **异地副本**：配置 `BACKUP_S3_*`（独立 RAM 用户，仅有备份 bucket 写权限）后，
  每次备份自动把 db.dump + 清单上传到该 bucket；未配置时告警 local-only（单点风险）。

演练通过标准：脚本退出码 0，输出对象校验结果（MinIO 模式）与 RTO。
**把时间、备份集路径、RTO 记入 `PUBLIC_BETA_CHECKLIST.md` 第 7 节后，该项才算完成。**

每日定时（服务器 crontab）：

```
0 3 * * * cd /opt/openprojects && make backup >> /var/log/objc-backup.log 2>&1
```

## 6. 已知边界与升级路径

| 项 | 预发现状 | Public Beta 前建议 |
|----|----------|--------------------|
| 对象存储 | 已切阿里云 OSS `digits`（版本控制 + 内网/公网双 endpoint） | 首批真实对象入库后补齐 OSS 对象恢复演练 |
| PostgreSQL | 单机容器卷 | 迁移云托管 RDS（自动备份/高可用） |
| TLS | 系统 nginx + certbot | 稳定后把 HSTS `max-age` 调长（当前 30 天） |
| 日志/监控 | `make prod-logs` 手工查看 | 接入云日志服务与 5xx 告警（清单第 8 节） |
| 备份 | 本机目录 + 可选 OSS 异地副本 | 配 `BACKUP_S3_*` 独立权限异地副本 + 含对象完整演练 |

## 7. 故障排查

- 容器未起：`make prod-logs`；server 反复重启通常是迁移失败（看 `OBJC_DATABASE_URL`）
- 502：检查 13000/13001 是否只绑 `127.0.0.1`、容器是否 healthy
- HTTPS 签发失败：DNS 未生效 / 80 端口未放行 / 域名未备案 / 挑战目录权限
- 预签名 URL 不可访问：检查 `OBJC_S3_PUBLIC_ENDPOINT` 是否为公网 endpoint（内网签名浏览器打不开）、
  时钟是否同步（SigV4 偏差 >15 分钟签名失效）、bucket 是否私有+权限正确

## 9. Public Beta 同机隔离与受限验收

阿里云北京主机运行系统 Nginx 和两套 Compose。保留现有 staging 项目 `openprojects-prod` 及其数据卷。生产模板使用固定项目名 `objc-production`，新建独立卷与网络。主域名继续走静态预告配置。生产 Admin 证书就绪后，公开 HTTPS 只返回 404。HTTP 只为精确主机名提供证书续期挑战。

| 环境 | Web 宿主端口 | Admin 宿主端口 | Admin SSH 目标 |
| --- | --- | --- | --- |
| staging | `172.17.33.108:13000`，经公开 staging TLS 反代 | `127.0.0.1:13001` | `127.0.0.1:14443`，对应 admin-staging.objc.com |
| production | `127.0.0.1:14000`，预告期间仅受限验收 | `127.0.0.1:14001` | `127.0.0.1:14444`，对应 admin.objc.com |

正式候选启动前，从 [生产变量模板](../deploy/beta.env.example) 准备权限为 0600 的 `/etc/objc/production.env`。所有凭据分开生成，数据库应用密码用高熵十六进制以供连接 URI 使用。保留 PostgreSQL 初始化超级用户的凭据供维护和备份，应用只使用独立的非超级用户，权限限于自己的数据库，运行迁移需要该库的所有权。上线前通过生产私有入口实测会话签发和注销、Cookie 属性、跨站请求、Admin 登录限流，以及 OSS 对 staging 和备份前缀的访问拒绝。测试命令只使用隔离测试项目及其凭据。

使用异地或 CI 构建的 amd64 发布镜像并固定镜像摘要。生产入口为 `make beta-config`、`make beta-up`、`make beta-status`。Web/Admin 宿主回环端口由 Nginx 代理，PostgreSQL 和 Server 无宿主发布端口。生产容器内存上限合计 624 MiB，CPU 配额合计 1.85 核，Docker 日志限制为每服务 3 个 10 MB 文件。采样是 2 vCPU、1.7 GiB 内存、约 937 MiB 可用内存，磁盘剩余 26 GiB，staging 四个容器合计约 201 MiB。候选验证前确认 staging 镜像构建已迁出，监控交换和 OOM，压测时记录 CPU 争用、可用内存、数据库连接和磁盘。现有容量数据只覆盖低流量时点。

### macOS 用 SSH 访问 Admin

在本机 `/etc/hosts` 加入 `127.0.0.1 admin-staging.objc.com admin.objc.com`（只影响本机）。开一个终端并保持连接。生产端口在生产证书、Admin 配置与容器就绪后可用。

```sh
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L 127.0.0.1:11443:127.0.0.1:14443 \
  -L 127.0.0.1:12443:127.0.0.1:14444   ubuntu@39.106.136.185
```

浏览器分别访问 `https://admin-staging.objc.com:11443/` 和 `https://admin.objc.com:12443/`，证书必须能够正常校验，再使用原有账号登录。Alpha.6 的 Admin 仍可能生成旧域名的草稿预览链接，使用时将链接的 origin 换成本次打开的 Admin origin，保留完整路径。候选 Admin 默认生成同源 HTTPS 预览链接，构建时不要覆盖 `VITE_WEB_BASE`。外部访问公开后台、管理 API、Web 预览路径及预览 API 应为 404，公开媒体代理剥离查询串以拒绝草稿媒体 token。隧道外侧只能接受 SSH 公钥认证。生产启用前为运营者分配仅允许转发到上述两个目标的专用 SSH key，指定 `PermitOpen` 并验证无 shell、无代理转发，撤销时移除对应 key。已有运维 SSH 保持可用。

专用 SSH key 在运营者 Mac 生成并由维护者管理。服务端可为它单列 `authorized_keys` 记录：

```text
restrict,port-forwarding,permitopen="127.0.0.1:14443",permitopen="127.0.0.1:14444",command="/usr/sbin/nologin" ssh-ed25519 <运营专用公钥>
```

使用专用 key 时给客户端命令加 `-i ~/.ssh/objc-admin-ed25519 -o IdentitiesOnly=yes`。验收正常转发、额外端口转发被拒和无法打开 shell 后，再把它作为正式运营入口。

### OSS 权限与恢复

1. 在阿里云 OSS 控制台选择华北 2（北京），创建私有、阻止公共访问、启用版本控制的 `objc-production` 或可用的同义名称。创建前核对公有和内网 endpoint。按实际运营流程配置 CORS，只允许正式产品需要的精确 origin、方法和请求头。Admin 上传需要核对其实际 HTTPS origin（包括隧道端口）。
2. 创建独立 RAM 运行身份，仅授权该生产桶下的实际上传、媒体及产物对象前缀（`_staging/*`、`media/*`、`artifacts/*`）。运行身份需要对应前缀的 `oss:GetObject`、`oss:PutObject`、`oss:DeleteObject`，固定版本路径另需 `oss:GetObjectVersion`、`oss:DeleteObjectVersion`。核对 multipart 操作并仅按实测授予所需动作。对生产桶本身授予 `oss:GetBucketVersioning` 以读取预设版本控制状态，按实测补充 BucketExists 所需的只读权限。运维身份先设好桶和版本控制，运行身份不授予创建桶、改策略或修改版本控制的权限。将 staging 桶和备份桶作为负向验收用例。
3. 复用异地备份桶，另为生产备份写入身份划出 `production/*`，仅授予该前缀的 `oss:PutObject`、`oss:ListParts`、`oss:AbortMultipartUpload`；恢复身份单独配置读取权限。在维护者控制的安全设备生成 age 密钥对并导出公钥（`age-keygen -y`），生产机器只保存 age 公钥。维护者离线保管并备份 age 私钥，配置 `OBJC_BETA_BACKUP_ENV` 指向 0600 的备份配置文件，设置 `OBJC_BETA_ENV`、`AGE_RECIPIENT_FILE`、`BACKUP_DIR`、`BACKUP_OSS_BUCKET`、`BACKUP_OSS_CONFIG`。调度每日 `make beta-backup`，给失败和备份超时设报警。产物是加密后的完整数据库转储和密文 SHA-256，异地对象副本另行配置与验证。
4. 按授权及跨境合规结论选择存放完整生产数据的恢复位置。现有韩国主机可先用于已获授权的去标识对象及独立恢复验证。验证时使用当日异地密文和离线私钥，在隔离网段校验密文哈希、解密并还原 PostgreSQL，复核包括账号、会话、管理员、审计和权益的完整性。恢复环境使用独立会话密钥，避免重用有效生产会话。下载按快照中记录的对象版本逐个核对大小与 SHA-256，记录 RPO/RTO。启用实际对象异地副本前必须验证历史版本也能回读，记录原版本到恢复版本的映射方案。没有证明恢复后固定版本下载正确前，禁止切换对象存储。
5. 生产受限验收失败时，保持 apex 静态预告，停止本次候选服务并恢复上个已验证镜像摘要。保留 PostgreSQL 与 OSS 数据。迁移出现不兼容时先还原到独立实例和隔离对象命名空间，完成授权、版本及哈希校验后再切换，禁止回退已有迁移或直接覆盖生产库。预告页回滚只需将 `objc-apex-hold.conf` 的启用链接指回原维护配置并通过 `nginx -t` 后 reload。
