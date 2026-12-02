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

**对象存储边界（预发阶段）**：`s3-staging.objc.com` 未解析，浏览器无法访问预签名
URL，因此**上传/下载功能暂不开放**。MinIO 仍以内网容器运行，供 server 启动、
对象存储演练后续使用；后续迁阿里云 OSS 时只需改 `OBJC_S3_*` 并开放对象存储域名，
代码无需改动。

## 1. 配置

```bash
cd /opt/openprojects
cp deploy/.env.prod.example deploy/.env.prod
```

必填项（缺一项 compose 启动即失败，不带默认值上线）：

- 两个域名（供 nginx 模板与证书使用）
- `POSTGRES_PASSWORD` / `MINIO_ROOT_PASSWORD` / `OBJC_ADMIN_PASSWORD`：强密码
  （`openssl rand -base64 24 | tr -d '/+='`）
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
- 下载/上传暂不可用（见第 0 节边界），此项不纳入本次验收

## 5. 备份与恢复演练（清单第 7 节阻断项）

```bash
make backup    # /var/backups/openprojects/<ts>/：db.dump + objects/ + sha256 清单
cd deploy && BACKUP_SET=/var/backups/openprojects/<ts> ../scripts/restore.sh
```

演练通过标准：脚本退出码 0，输出 `objects verified: N files, sha256 all match` 与
RTO。**把时间、备份集路径、RTO 记入 `PUBLIC_BETA_CHECKLIST.md` 第 7 节后，该项才算完成。**

每日定时（服务器 crontab）：

```
0 3 * * * cd /opt/openprojects && make backup >> /var/log/objc-backup.log 2>&1
```

备份只落在本机 `BACKUP_DIR`；建议再同步一份到其他机器或云存储（单机盘损坏 = 备份同损，
这是方案 A 的已知边界）。

## 6. 已知边界与升级路径

| 项 | 预发现状 | Public Beta 前建议 |
|----|----------|--------------------|
| 对象存储 | 内网 MinIO，浏览器不可达 | 补 s3 DNS 或迁阿里云 OSS；改 `OBJC_S3_*` 即可 |
| PostgreSQL | 单机容器卷 | 迁移云托管 RDS（自动备份/高可用） |
| TLS | 系统 nginx + certbot | 稳定后把 HSTS `max-age` 调长（当前 30 天） |
| 日志/监控 | `make prod-logs` 手工查看 | 接入云日志服务与 5xx 告警（清单第 8 节） |
| 备份 | 本机目录 | 异地副本 + 恢复演练记录 |

## 7. 故障排查

- 容器未起：`make prod-logs`；server 反复重启通常是迁移失败（看 `OBJC_DATABASE_URL`）
- 502：检查 13000/13001 是否只绑 `127.0.0.1`、容器是否 healthy
- HTTPS 签发失败：DNS 未生效 / 80 端口未放行 / 域名未备案 / 挑战目录权限
- 预签名 URL 不可访问：预期行为（s3 域名未开放），不是故障
