# RustDesk 入口与部署状态

## 一、需求与验收范围（2026-12-04）

- DNS 不修改。远程连接子域名不发布网页，不再返回词境主页，也不提供网站 API。
- RustDesk 对公网只使用 TLS 443，不开放 TCP / UDP 21114–21119。
- 控制端和被控端包括 Windows 11、Windows Server、macOS、Ubuntu；均尚未安装客户端。
  主人本次明确选择先完成服务端部署及协议验证，客户端跨网远控随后验收，不能仅凭“最新版本”认定兼容。
- 主人接受 WSS 模式下远控会话走中继、不能使用常规 TCP / UDP 打洞的取舍。
- 保留 80 上的 ACME 令牌验证供现有证书续期；其他普通 HTTP / HTTPS 请求返回 204 空响应。
- 不修改词境主域名、数据库、SSH 或现有安全组规则。

真实域名、地址和备份位置只保存在私有部署记录，不写入公开仓库。
技术上的“不发布网页”不等同于监管部门已经认定服务符合“仅 API”的备案分类。

## 二、已经实施：无网页入口

云端现有 nginx 为远程连接子域名使用独立虚拟主机：

1. 普通路径（包括首页、静态资源、登录页和网站 API）返回 **204，响应正文为零字节**。
2. 不重定向到主站，不挂载网站根目录，不向词境后端转发。
3. 仅 `/.well-known/acme-challenge/` 读取证书验证令牌，类型为纯文本；令牌不存在则断开连接，
   不返回 nginx 的 HTML 错误页。
4. 使用现有证书，不修改 DNS。

此处的“空响应”指正常 HTTP 请求；不把 HTTP 204 伪称成已经可用的 RustDesk API。
`/ws/id` 和 `/ws/relay` 已接入 RustDesk：仅 HTTPS 上的 GET WebSocket 升级请求进入后端；
普通请求及明文 WebSocket 升级仍返回 204。

### 持久配置

实现位于 [`render-nginx.sh`](../word-puzzle/deploy/cloud/render-nginx.sh)：

- `WP_EXTRA_DOMAINS` 仍包含所有附加证书域名，包括无网页域名，以免重新签证书时漏掉它。
- `WP_NO_WEB_DOMAINS` 指定其中不提供网页的域名。
- 生产机在 `/etc/nginx/lexica-no-web-domains` 保存空格分隔的无网页域名列表；
  文件存在时优先于环境变量，普通重新部署不能因遗漏变量而恢复网页。
- 持久列表中的域名未出现在 `WP_EXTRA_DOMAINS`、试图关闭主域名、格式错误或重复时，
  渲染器明确报错并保留原配置。

`install.sh` 和 `enable-tls.sh` 共用渲染器；本次只更新渲染器与 nginx 入口，
没有运行整站安装或数据库迁移。

### 验证

- 本机云部署测试 34 项通过，覆盖新域名分流、无证书状态、持久配置及错误时保留原配置。
- 开发 VM 的隔离 nginx 实例：48 项 HTTP / HTTPS 空正文检查，以及两种协议的 ACME 令牌检查通过；
  未替换开发 VM 正在服务的站点。
- 云端回环地址的 48 项检查通过：GET / POST / OPTIONS 请求均为 204、零字节。
- 工作站直连公网：HTTP / HTTPS 的首页、静态资源、网站 API、待接入 WSS 路径均为 204、零字节。
- 词境主域名及其 www 域名仍返回 200；主域名未登录访问受保护 API 仍返回 401。
- `certbot renew --cert-name <证书名> --dry-run` 已通过全部三个域名的模拟续期，
  验证使用测试 CA，未替换正式证书。

## 三、仅 443 的 RustDesk

> **2026-12-04 客户端实测发现根因：** OSS 1.1.16 不支持通过 WebSocket 注册设备。
> macOS 客户端虽能建立 WSS，却收到 `NOT_SUPPORT` 并断开，设备未注册；
> 因此原部署不能用于仅 443 的客户端远控。不要以重配客户端或看到 101 / Ready 代替验收。
>
> 同日云端已切换为社区维护的 [Patina 0.1.2](https://github.com/gleruzh/patina/releases/tag/v0.1.2)
> ID 服务，保留官方 1.1.16 中继。隔离测试中，两台只访问 443 的 Linux 官方客户端已成功显示桌面并传递鼠标；
> 云端公网的同一 IP 双设备注册、路由、断线重连及身份冲突协议检查也已通过。
> 随后 Windows 启动 RustDesk 服务后，主人确认 Windows 与 macOS 可以双向连接；
> 画面、输入及稳定性仍需进一步验收。

以前的“开放 21115 / 21116 / 21117”方案已被本次需求取代，**不得据此开放端口**。

根据 [RustDesk 官方 WSS 说明](https://rustdesk.com/docs/en/self-host/rustdesk-server-pro/faq/#8-add-websocket-secure-wss-support-for-the-id-server-and-relay-server-to-enable-secure-communication-for-all-platforms)，
仅 443 的方案需要支持并启用 WebSocket 的客户端。该说明位于 Pro 文档并提及定制客户端
`allow-websocket=Y`；它不能证明所有平台的普通 OSS 客户端都已满足要求。
没有必要为此发布浏览器网页或 Web 控制台。

实际链路：

```text
兼容客户端 ── WSS 443 ── TLS 入口
                         ├── /ws/id    → 回环 socket → 隔离网络中的 hbbs
                         └── /ws/relay → 回环 socket → 隔离网络中的 hbbr

普通浏览器请求 ── HTTP / HTTPS ── 204 空正文
ACME 验证请求   ── HTTP        ── 验证令牌
```

云端部署限制已于 2026-12-04 解除：服务商明确允许轻量服务器自用 RustDesk，`AGENTS.md` 已相应授权
自用 RustDesk 中继（hbbs/hbbr，仅 443 WSS），可以启动中继与上述反向代理。
服务商许可与备案审核是两回事：许可只覆盖远控中继本身，网站对公众开放仍以备案通过为准。

### 3.1 版本与隔离

- 中继 `hbbr` 使用官方 **RustDesk Server OSS 1.1.16**；ID 服务 `hbbs` 使用
  **Patina 0.1.2**，一个非官方的 AGPL-3.0 开源分支。工作站从其固定摘要的发布镜像提取对应架构的
  `hbbs`，再和官方 zip 一起经 SSH 上传；安装器逐一校验两种架构的 SHA-256。
  Patina 源码和许可证见其[发布页面](https://github.com/gleruzh/patina/releases/tag/v0.1.2)。
- [`install-rustdesk.sh`](../word-puzzle/deploy/cloud/install-rustdesk.sh) 安装独立的
  `rustdesk-hbbs`、`rustdesk-hbbr` 服务，使用无登录权限的 `rustdesk` 系统账号。
  官方二进制在 `/opt/rustdesk-server/1.1.16`，Patina 在 `/opt/rustdesk-server/patina-0.1.2`，
  数据和密钥在 `/var/lib/rustdesk-server`；
  数据目录 0700、私钥 0600，均不在 Web 目录。
- 两服务共享 systemd `PrivateNetwork` 网络命名空间，原生端口只存在于该隔离网络。
  宿主机仅有 `127.0.0.1:21118`、`127.0.0.1:21119` 两个 socket，
  由 `systemd-socket-proxyd` 转入隔离网络。没有开放公网原生 TCP/UDP 端口，也未改防火墙。
- hbbs 会在启动时解析中继域名；它独有的 `/etc/hosts` 挂载把该名称指向同机回环，
  避免隔离网络没有 DNS 导致上游悄悄丢弃中继地址。系统 hosts、公网 DNS 均不改。
  健康检查还会核对 hbbs 实际广播的地址，不能只检查进程存在。
- 两服务均使用 `-k _`（从同一密钥文件读取公钥并强制校验），hbbs 设置 `ALWAYS_USE_RELAY=Y`。
  密钥检查发生在 hbbs 的会话请求、hbbr 的配对请求，不在 WebSocket 握手阶段；
  不应把公钥当作用户账号、设备注册访问控制列表或设备端远控密码。

### 3.2 持久 WSS 配置

[`rustdesk-wss.inc`](../word-puzzle/deploy/cloud/rustdesk-wss.inc) 只代理两个精确路径，
覆盖 `X-Real-IP`、`X-Real-Port`、`X-Forwarded-For`，清空客户端的 `Forwarded` 和 `X-Forwarded-Host`。
不转发网页，不提供 Web 控制台或管理 API。

`/etc/nginx/lexica-rustdesk-domain` 保存唯一启用的域名；
渲染器验证它属于无网页域名、片段文件存在，有证书才包含片段。
该持久标记让后续整站部署或重新渲染保留 WSS；错误标记会报错，不覆盖原配置。
其他无网页域名不会顺带启用中继。

已有证书和无网页入口的服务器，可按以下顺序部署（真实变量从私有记录获取）：

```bash
# 在工作站下载对应架构的官方 zip，并从固定镜像提取 Patina hbbs：
docker pull --platform linux/amd64 ghcr.io/gleruzh/patina@sha256:d1365b188dac3ad6f7d4ec1ea147955cba644128773355348ad2c4fd5e09b28c
docker create --name patina-extract --platform linux/amd64 ghcr.io/gleruzh/patina@sha256:d1365b188dac3ad6f7d4ec1ea147955cba644128773355348ad2c4fd5e09b28c
docker cp patina-extract:/usr/local/bin/hbbs ./patina-hbbs
docker rm -v patina-extract
# 将两个文件经 scp 上传；不要在云端拉 GitHub。arm64 测试机改用 linux/arm64。
# 以下在服务器以 root 执行，先备份 nginx 配置、渲染器及已有 RustDesk 数据。
RD_DOMAIN="$REMOTE_DOMAIN" RD_TOTAL_MBPS=100 RD_SINGLE_MBPS=20 \
  bash word-puzzle/deploy/cloud/install-rustdesk.sh /path/to/rustdesk-server-linux-amd64.zip /path/to/patina-hbbs
WP_DOMAIN="$SITE_DOMAIN" WP_EXTRA_DOMAINS="$ALL_EXTRA_DOMAINS" \
  bash word-puzzle/deploy/cloud/render-nginx.sh
python3 word-puzzle/tools/check_rustdesk.py --host "$REMOTE_DOMAIN" \
  --connect 127.0.0.1 --key-file /var/lib/rustdesk-server/id_ed25519.pub
```

安装器不运行整站安装、不签证书、不操作网站数据库；已有密钥保留。
重新运行会重启 RustDesk，正在远控时应先安排维护窗口。

### 3.3 带宽与告警

主人确认服务器峰值为 200 Mbit/s，锐驰型不限流量（2026-12-05 确认）。
中继限制为**总计 100 Mbit/s、单会话 20 Mbit/s**（2026-12-05 由 20/10 上调：实测三个会话加词境网站合计仅约 0.06 MB/s，200 Mbit/s 峰值余量充足，提高单会话画质上限）。
上游参数使用 1024² bit/s，安装器把十进制 Mbit/s 换算后写入 `/etc/rustdesk/server.env`；
`LIMIT_SPEED` 也设为单会话限额，避免上游默认降级限速反而高于所设上限。
这是双向有效载荷的合计上限，不是每个方向各有 20 Mbit/s，也不包含全部 TLS/TCP 开销。

`rustdesk-monitor.timer` 每分钟检查实际广播地址、实际限额及两个 WebSocket 后端；
隔离回环计数用于估算中继速率，达到总限额 80% 写 warning，检查失败写 error 并退出失败。
这不是精确计费统计。**告警目前仅写 systemd journal，未配置邮件、短信或其他外部通知渠道。**

```bash
systemctl status rustdesk-hbbs rustdesk-hbbr rustdesk-monitor.timer
journalctl -u rustdesk-monitor --since today
journalctl -u rustdesk-monitor -p warning --since today
```

20 Mbit/s 不能保证高动态 4K / 32 位色深 / 60 Hz。远控传输的是压缩视频，不是原始像素流；
静态桌面可能足够，实际画质和帧率仍需用两端编码能力和真实画面测试。

### 3.4 本次验证结果

以下速率数字是 2026-12-04 在**旧限额（总计 20 / 单会话 10 Mbit/s）**下的实测记录，
仅作当时的验收证据；现行限额已于 2026-12-05 上调为总计 100 / 单会话 20 Mbit/s，
旧数字不是限制，不得据此判断带宽余量或拒绝部署。

[`check_rustdesk.py`](../word-puzzle/tools/check_rustdesk.py) 使用 Python 标准库实际发送
TLS、WebSocket 和 RustDesk protobuf 消息，无新增运行依赖：

- 本机云部署回归测试 35 项通过。
- 开发 VM 和云端回环均通过 48 项普通 HTTP/HTTPS 空 204 检查，明文升级被拒绝；
  正确／错误／缺失密钥的会话请求、双向二进制中继及重新配对均通过。
- 开发 VM 单会话约 9.07 Mbit/s，三会话合计约 19.44 Mbit/s；
  云端回环分别约 9.29 和 19.95 Mbit/s，均未超过限额。
- 工作站经公网 443 重复通过协议验证，不仅是得到 WebSocket 101。
  伪造来源头没有进入 hbbs/hbbr 日志，记录的是 nginx 看到的实际连接来源。
- 工作站直连公网 TCP 21114–21119 全部不可达；宿主机无原生 TCP/UDP 监听，
  WebSocket 后端仅回环可达。
- 开发 VM 实测服务重启后命名空间及配对恢复；云端服务与监控已启用开机启动，
  重新运行 nginx 渲染器后 WSS 仍可用。没有为验收重启云服务器。
- VM 实际中继流量触发 80% warning（估算 18.72 Mbit/s）。
- 云端 HTTP/HTTPS 的 ACME 令牌检查通过。主站及 www 仍为 200，
  受保护 `/word-puzzle/api/banks` 匿名为 401；
  `/word-puzzle/api/auth/me` 按现有设计是 200、`user: null`，不是保护失效。
- 网站后端 PID 和启动时间未变，原网站回环 nginx 配置及 SSH 配置校验和未变；
  没有打开、复制或修改网站数据库。
- Patina 切换后，云端部署回归测试 37 项通过；工作站经公网 443 通过正确／错误密钥、
  双向中继及重新配对检查。两台模拟设备同 IP 注册、分别接收连接请求、身份冲突拒绝、
  断线重连和 40 秒保活均通过；这些不是实际桌面验收。
- 切换后监控检查成功，主站返回 200、匿名访问受保护词库 API 返回 401；宿主机的
  21118 / 21119 仍只监听回环，原生端口没有公网监听。切换没有重启网站或操作网站数据库。
- 主人确认 Windows 能连接 macOS；Windows 启动 RustDesk 服务后，macOS 也能连接 Windows。
  云端确认 Windows ID 已注册；未将此当作画面、输入或稳定性验收。

### 3.5 后续客户端验收

切换前 macOS 1.5.3 实测设备注册失败，Windows 设备也未在云端 ID 库注册。
切换后 Linux 客户端的远程图像和鼠标已在隔离环境验证，生产 Windows / macOS 已确认双向连接，
但远程图像、键鼠输入、4K/60Hz 和四种系统兼容性尚未验收。
官方客户端 1.5.3 的源码含 `allow-websocket=Y`，其域名模式根据 `api-server` 是否以
`https` 开头选择 WSS；因此不能只填 ID 域名便断言会使用 TLS。
候选配置为：ID 服务器填远控域名、Relay 填同域名、公钥从服务器公钥文件取得，
启用 `allow-websocket=Y`，API 地址填 `https://<远控域名>` 以选择 WSS。
这里的 API 地址仅用于客户端传输选择，本 OSS 入口没有账户 API，不能用于官网登录。
这些是客户端实测起点，不是已验证的各平台操作步骤。

后续必须在 Windows 11、Windows Server、macOS、Ubuntu 实机确认设置生效，
跨网建立真实远控会话，验证图像、输入、断线重连、错误密钥、稳定性与资源占用。
被控端启用人工确认或独立强密码，只控制明确授权的设备。

OSS 1.1.16 的 `handle_tcp` 对 `RegisterPk` 返回 `NOT_SUPPORT`，设备发现及控制消息
还依赖 UDP 路由；只删除这一拒绝分支并不足以实现 WSS。若研究免费修复，须同时设计
注册、保活、断线清理、同一来源多设备的路由及中继协商，保留原有身份冲突校验。
上游源码采用 AGPL-3.0，修改并通过网络提供服务时须核对对应源码提供义务。
上游曾有 [WebSocket 注册与可达性方案](https://github.com/rustdesk/rustdesk-server/pull/657)，
未合并，维护者关闭时说明这属于 Pro 功能；其中使用来源 IP 与端口 0 识别连接，
同一公网 IP 下多个设备和连接生命周期仍需独立核验，不能直接当作已验证修复部署。

## 四、证书与回滚

- 80 的 ACME 令牌入口不是内容网页，不提供目录列表；保留它避免影响包含多个域名的现有证书续期。
- Patina 切换前已单独备份 RustDesk 数据、密钥、环境文件、服务单元、监控程序和 WSS 片段；
  位置见私有部署记录。若要回退到原官方 ID 服务，恢复其中的 `/etc/rustdesk`、RustDesk
  systemd 单元、监控程序和 nginx WSS 片段，执行 `systemctl daemon-reload`，重启
  `rustdesk-hbbs` 并启动 `rustdesk-hbbr` 与两个 socket，再经 `nginx -t` 后重载 nginx。
  保留现有数据和密钥，不需要恢复网站数据库；回退后仅 443 的设备注册会再次失效。
- 本次变更前已备份 nginx 配置、代理头配置和被替换的渲染器；真实备份位置放在私有部署记录。
- 若恢复到变更前：恢复备份中的渲染器与 nginx 配置，移除本次新增的无网页域名配置文件，
  执行 `nginx -t` 成功后重载。这样会重新显示原主页，须由主人明确决定，不能自动用于日常部署。
- **本次 RustDesk 回滚不恢复网页**：停止并禁用 `rustdesk-monitor.timer`、
  `rustdesk-ws@.socket` 模板的 21118、21119 实例、对应代理服务、
  `rustdesk-hbbr` 和 `rustdesk-hbbs`，移除 `/etc/nginx/lexica-rustdesk-domain`，
  保留 `/etc/nginx/lexica-no-web-domains`，用现有变量重新渲染、`nginx -t` 后重载。
  两个 WSS 路径恢复为空 204。数据和密钥目录保留，避免将来重装丢失服务器身份。
- 如需回退本次渲染器本身，使用此次备份的两份渲染器和 nginx 配置（具体位置在私有记录）。
  不要拿更早的“恢复主页”备份代替。无需恢复或迁移网站数据库。

## 五、资料

- [RustDesk Server OSS 安装指南](https://rustdesk.com/docs/en/self-host/rustdesk-server-oss/install/)
- [RustDesk 客户端配置](https://rustdesk.com/docs/en/self-host/client-configuration/)
- [RustDesk 官方服务端发布](https://github.com/rustdesk/rustdesk-server/releases)
- [RustDesk 官方 WSS 说明](https://rustdesk.com/docs/en/self-host/rustdesk-server-pro/faq/#8-add-websocket-secure-wss-support-for-the-id-server-and-relay-server-to-enable-secure-communication-for-all-platforms)
