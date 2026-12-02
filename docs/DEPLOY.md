# DEPLOY.md — 生产/预发部署 Runbook

> 目标：在一台云服务器（方案 A：单机 docker compose + Caddy 自动 HTTPS）上部署
> objc.com 预发（staging）环境，并完成 PUBLIC_BETA_CHECKLIST 第 7 节备份恢复演练。
> 生产上线前阻断项见 `PUBLIC_BETA_CHECKLIST.md`，本文只覆盖部署与演练操作。

## 0. 前置条件

| 项 | 要求 |
|----|------|
| 服务器 | 2C4G Linux VPS，已安装 Docker ≥ 24 与 compose 插件 |
| 域名 | 3 条 A 记录指向服务器 IP：`WEB_DOMAIN` / `ADMIN_DOMAIN` / `S3_DOMAIN` |
| ICP 备案 | 中国大陆服务器必须已完成备案，否则 80/443 会被阻断 |
| 防火墙 | 安全组只放行 22 / 80 / 443；其余端口一律不放行 |
| 代码 | `git clone` 本仓库，或 rsync（不含 node_modules） |

## 1. 配置

```bash
cp deploy/.env.prod.example deploy/.env.prod
```

必填项（缺一项 compose 会直接启动失败，不会带默认值上线）：

- 三个域名、`ACME_EMAIL`
- `POSTGRES_PASSWORD` / `MINIO_ROOT_PASSWORD` / `OBJC_ADMIN_PASSWORD`：强密码
  （`openssl rand -base64 24`）
- `OBJC_SESSION_SECRET`：`openssl rand -hex 32`
- `CORS_ALLOWED_ORIGINS`：前台与后台两个域名的 https 地址（逗号分隔）

`deploy/.env.prod` 含真实密钥，已在 `.gitignore`（`.env.*`）中排除，严禁提交。

## 2. 启动与验证

```bash
make prod-up
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod ps
```

启动顺序：postgres/minio 健康后起 server（自动执行迁移）→ web/admin → caddy 签发证书。

验证清单：

```bash
curl -s https://$WEB_DOMAIN/api/v1/projects | head -c 200        # 前台目录 API（经 Next 服务端转发）
curl -sI https://$WEB_DOMAIN | grep -i strict                    # HSTS 头
curl -s https://$ADMIN_DOMAIN -o /dev/null -w '%{http_code}\n'   # 后台 200，响应含 noindex
curl -s https://$S3_DOMAIN/minio/health/live                     # 对象存储健康
```

- 首次 HTTPS 签发需要 10–30 秒；证书落在 `caddy_data` 卷
- 用 `OBJC_ADMIN_EMAIL/PASSWORD` 登录后台，**首次登录后立即修改密码**
- 后台上传一个测试媒体，确认预签名直传（浏览器 → S3 域名）可用

## 3. 备份与恢复演练（清单第 7 节阻断项）

```bash
# 手动触发一次备份
make backup    # 产出 /var/backups/openprojects/<ts>/：db.dump + objects/ + sha256 清单

# 真实恢复演练：恢复到独立库/独立 bucket，逐文件核对 SHA256，不影响线上
cd deploy && BACKUP_SET=/var/backups/openprojects/<ts> ../scripts/restore.sh
```

演练通过标准：脚本退出码 0，输出 `objects verified: N files, sha256 all match` 与 RTO。
**把时间、备份集路径、RTO 记入 `PUBLIC_BETA_CHECKLIST.md` 第 7 节后，该项才算完成。**

每日定时（服务器 crontab）：

```
0 3 * * * cd /opt/openprojects && make backup >> /var/log/objc-backup.log 2>&1
```

备份只落在本机 `BACKUP_DIR`；建议再同步一份到对象存储另一 bucket 或另一台机器
（本机盘损坏 = 备份同损，这是单机方案的已知边界）。

## 4. 已知边界与升级路径

| 项 | 预发现状 | Public Beta 前建议 |
|----|----------|--------------------|
| PostgreSQL | 单机容器卷 | 迁移到云托管 RDS（自动备份/高可用） |
| 对象存储 | 单机 MinIO（经 Caddy 代理） | 迁移到云 OSS/COS；`OBJC_S3_*` 指向云端点即可，代码无需改 |
| TLS | Caddy 自动签发 | 稳定后把 HSTS `max-age` 调长（当前 30 天） |
| 对象存储流量 | server 与预签名下载都经 S3 域名回源（本机 hairpin） | 迁 OSS 后消失；预发流量小，可接受 |
| 日志/监控 | `make prod-logs` 手工查看 | 接入云日志服务与 5xx 告警（清单第 8 节） |

## 5. 故障排查

- 容器未起：`make prod-logs`；`server` 反复重启通常是迁移失败（看 `OBJC_DATABASE_URL`）
- HTTPS 签发失败：DNS 未生效 / 80 端口未放行 / 域名未备案
- 预签名直传 403：`CORS_ALLOWED_ORIGINS` 未包含来源域名，或 `MINIO_ROOT_PASSWORD` 与 server 读到的不一致
- 下载直链 404：`OBJC_S3_ENDPOINT`（即 `S3_DOMAIN`）与签发时不一致会导致签名失效，改 `.env.prod` 后需 `make prod-up` 重建 server
