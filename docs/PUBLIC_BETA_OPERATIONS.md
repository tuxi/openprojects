# Public Beta 操作交接

## 阿里云 OSS 与 RAM

1. 在 OSS 控制台的 Bucket 列表创建华北 2（北京）的 `objc-production`，设为私有，启用阻止公共访问与版本控制。若名称已占用，将实际名称同步到运行策略的所有 ARN 和 `PROD_OSS_BUCKET`。保留 staging 的 `digits`，备份继续使用 `objc-backup` 的 `production/` 前缀。先在控制台确认备份桶的地域在境内。
2. 在 RAM 控制台打开「权限管理 → 权限策略 → 创建权限策略 → 脚本编辑」，分别粘贴以下 JSON。运行及备份身份采用仅编程访问的专用 RAM 用户，每个身份只绑定对应的自定义策略。恢复策略附给仅在演练期间可扮演的角色或临时恢复身份。
3. 将运行身份的 AccessKey 写入主机上 0600 的 `/etc/objc/production.env`，备份身份写入单独的 0600 ossutil 配置。恢复凭据只在境内隔离恢复会话使用。控制台管理员只用于配置，不创建主账号 AccessKey。
4. 生产 Admin 浏览器直传 OSS 时，使用精确 Origin `https://admin.objc.com:12443`，允许上传实际使用的 PUT 和请求头，并验证预检及返回头。公开 Web 的跨域规则以实际媒体/下载请求为准；不共用 staging CORS。

| 建议身份名 | 可直接粘贴的策略 | 验收范围 |
| --- | --- | --- |
| `objc-production-runtime` | [运行 JSON](../deploy/ram/objc-production-runtime.json) | 生产桶预设版本状态可读，三个运行前缀上传/拷贝/读取，产物按 version ID 下载和草稿清理。验证 `digits`、备份前缀和桶策略修改均被拒绝。 |
| `objc-production-backup` | [备份 JSON](../deploy/ram/objc-production-backup.json) | 向 `objc-backup/production/` 写入密文和哈希，允许本前缀分片操作。验证读取、删除和写入其他前缀均被拒绝。 |
| `objc-production-restore` | [恢复 JSON](../deploy/ram/objc-production-restore.json) | 按事件记录的精确对象名获取密文或指定版本。验证写入、删除和读取其他备份均被拒绝。无需全桶列举。 |

运行时使用单次预签名 PUT。版本控制由运维预设，运行身份无需 `PutBucketVersioning`。OSS 对象异地副本和固定版本恢复另验，普通复制会生成新版本 ID。需要恢复版本时先在隔离环境验证版本映射及真实下载哈希。参阅 [OSS 权限操作表](https://help.aliyun.com/zh/oss/user-guide/authorization-syntax-and-elements) 和 [对象复制的版本行为](https://help.aliyun.com/zh/oss/developer-reference/copyobject/)。

## macOS 上生成及保管 age 密钥

在维护者 Mac 安装 age，生成一次生产密钥。将私钥目录放在启用 FileVault 的设备上，或将目录改为已挂载的加密离线卷。把私钥再做一份加密的离线副本，确认可打开并在测试密文上验证恢复。

```sh
brew install age
umask 077
install -d -m 700 "$HOME/.config/objc-backup"
age-keygen -o "$HOME/.config/objc-backup/production.agekey"
age-keygen -y "$HOME/.config/objc-backup/production.agekey" > "$HOME/.config/objc-backup/production.recipient"
scp "$HOME/.config/objc-backup/production.recipient" ubuntu@39.106.136.185:/tmp/objc-production.recipient
ssh ubuntu@39.106.136.185 'sudo install -d -m 0755 /etc/objc && sudo install -m 0644 /tmp/objc-production.recipient /etc/objc/production.recipient && rm /tmp/objc-production.recipient'
```

仅交接 `production.recipient`。完整账号备份只能在已确认的境内存储和隔离恢复环境中处理。韩国节点只接收符合授权和合规要求的对象及脱敏演练数据。不要在 Mac 的地理位置和安全边界未经确认时下载完整账号备份。

在授权的境内隔离恢复终端，用恢复身份下载同一时间戳的 `db.dump.age` 与 `manifest.sha256`。新建隔离库并预建所需应用角色，核对连接目标后执行。解密流直接进入 PostgreSQL，磁盘只保留密文。Mac 用 `shasum -a 256`，Linux 可用 `sha256sum`。

```sh
set -o pipefail
shasum -a 256 -c manifest.sha256
age -d -i "<离线挂载点>/production.agekey" db.dump.age |
  pg_restore --exit-on-error --dbname="<境内隔离恢复库连接串>"
```

对比项目、账号、会话、权益、审计记录数，并按原始对象版本验证大小和 SHA-256。恢复环境保持隔离，回放上线前撤销恢复库内原有会话。演练结束卸载私钥介质、撤销临时读取权限并记录 RPO/RTO。

## macOS 正式 Admin

现有主机已配置登录限流区，新主机需先加载 [登录限流定义](../deploy/nginx/conf.d/objc-admin-limit.conf)。先在阿里云解析核对 `admin.objc.com A 39.106.136.185`。生产证书生效后，公开后台及管理 API 均应返回 404。维护者生成专用 key：

```sh
ssh-keygen -t ed25519 -a 64 -f "$HOME/.ssh/objc-admin-ed25519" -C "objc-admin-tunnel"
cat "$HOME/.ssh/objc-admin-ed25519.pub"
```

仅交接公钥内容。服务器专用条目使用 `restrict,port-forwarding,permitopen="127.0.0.1:14443",permitopen="127.0.0.1:14444",command="/usr/sbin/nologin"`，普通运维 SSH key 保持独立。在 Mac 的 `/etc/hosts` 添加 `127.0.0.1 admin.objc.com admin-staging.objc.com`，随后执行：

```sh
ssh -NT -i "$HOME/.ssh/objc-admin-ed25519" -o IdentitiesOnly=yes \
  -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L 127.0.0.1:12443:127.0.0.1:14444 \
  -L 127.0.0.1:11443:127.0.0.1:14443 ubuntu@39.106.136.185
```

打开 [正式 Admin](https://admin.objc.com:12443/) 或 [staging Admin](https://admin-staging.objc.com:11443/)。证书正常校验后登录。验收包括登出后旧会话返回 401，经隧道预览和上传通过，公网复用预览链接返回 404，SSH 专用 key 无法打开 shell 或访问其他转发目标。服务器部署细节见 [DEPLOY](DEPLOY.md#9-public-beta-同机隔离与受限验收)。

## 每日备份和告警

配置 [备份定时服务](../deploy/systemd/objc-beta-backup.timer)，每天北京时间 03:00 调用 `make beta-backup`。首次启用前手工验收密文上传、哈希、还原与失败状态。生产告警当前不启用投递。在接收渠道就绪后，用 root-only 的 `/etc/objc/backup-alert.curl` 提供接收 URL 和所需请求头，接收端接受 JSON `{"text":"..."}`。在隔离配置中运行 `make beta-alert-test`，核对发送状态和接收端实收；再用备份服务失败触发测试覆盖告警路径。
