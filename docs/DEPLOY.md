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
