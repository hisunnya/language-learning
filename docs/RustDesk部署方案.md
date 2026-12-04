# RustDesk 入口与部署状态

## 一、最新需求（2026-12-04）

- DNS 不修改。远程连接子域名不发布网页，不再返回词境主页，也不提供网站 API。
- RustDesk 对公网只使用 TLS 443，不开放 TCP / UDP 21114–21119。
- 控制端和被控端包括 Windows 11、Windows Server、macOS、Ubuntu；均尚未安装客户端，
  需选择并实测支持 WSS 的版本，不能仅凭“最新版本”认定兼容。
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
目前 `/ws/id` 和 `/ws/relay` 同样返回 204，**尚未接入 RustDesk**。

### 持久配置

实现位于 [`render-nginx.sh`](../word-puzzle/deploy/cloud/render-nginx.sh)：

- `WP_EXTRA_DOMAINS` 仍包含所有附加证书域名，包括无网页域名，以免重新签证书时漏掉它。
- `WP_NO_WEB_DOMAINS` 指定其中不提供网页的域名。
- 生产机在 `/etc/nginx/lexica-no-web-domains` 保存空格分隔的无网页域名列表；
  文件存在时优先于环境变量，普通重新部署不能因遗漏变量而恢复网页。
- 持久列表中的域名未出现在 `WP_EXTRA_DOMAINS`、试图关闭主域名、格式错误或重复时，
  渲染器明确报错并保留原配置。

`install.sh` 和 `enable-tls.sh` 共用渲染器；本次只更新渲染器与 nginx 入口，
没有运行整站安装或数据库迁移。未提交或推送代码。

### 验证

- 本机云部署测试 34 项通过，覆盖新域名分流、无证书状态、持久配置及错误时保留原配置。
- 开发 VM 的隔离 nginx 实例：48 项 HTTP / HTTPS 空正文检查，以及两种协议的 ACME 令牌检查通过；
  未替换开发 VM 正在服务的站点。
- 云端回环地址的 48 项检查通过：GET / POST / OPTIONS 请求均为 204、零字节。
- 工作站直连公网：HTTP / HTTPS 的首页、静态资源、网站 API、待接入 WSS 路径均为 204、零字节。
- 词境主域名及其 www 域名仍返回 200；主域名未登录访问受保护 API 仍返回 401。
- `certbot renew --cert-name <证书名> --dry-run` 已通过全部三个域名的模拟续期，
  验证使用测试 CA，未替换正式证书。

## 三、尚未部署：仅 443 的 RustDesk

以前的“开放 21115 / 21116 / 21117”方案已被本次需求取代，**不得据此开放端口**。

根据 [RustDesk 官方 WSS 说明](https://rustdesk.com/docs/en/self-host/rustdesk-server-pro/faq/#8-add-websocket-secure-wss-support-for-the-id-server-and-relay-server-to-enable-secure-communication-for-all-platforms)，
仅 443 的方案需要支持并启用 WebSocket 的客户端。该说明位于 Pro 文档并提及定制客户端
`allow-websocket=Y`；它不能证明所有平台的普通 OSS 客户端都已满足要求。
没有必要为此发布浏览器网页或 Web 控制台。

拟议链路：

```text
兼容客户端 ── WSS 443 ── TLS 入口
                         ├── /ws/id    → 本机 hbbs WebSocket
                         └── /ws/relay → 本机 hbbr WebSocket

普通浏览器请求 ── HTTP / HTTPS ── 204 空正文
ACME 验证请求   ── HTTP        ── 验证令牌
```

云端部署限制已于 2026-12-04 解除：服务商明确允许轻量服务器自用 RustDesk，`AGENTS.md` 已相应授权
自用 RustDesk 中继（hbbs/hbbr，仅 443 WSS），可以启动中继与上述反向代理。
服务商许可与备案审核是两回事：许可只覆盖远控中继本身，网站对公众开放仍以备案通过为准。

后续实施的必要条件：

1. 明确可部署中继与反向代理的目标环境。
2. 实测每种系统的客户端 WSS 支持、配置方法及服务端版本兼容性。
3. 核对 hbbs / hbbr 的 Key 参数并强制正确密钥；两端实测错误 Key 和缺失 Key 被拒绝。
   公钥用于服务器校验，不应把它当作用户账户、访问控制列表或设备端远控密码的替代品。
4. 服务使用专用系统账号；私钥和数据库位于非 Web 目录，不进 Git，不通过网页分发私钥。
5. 原生端口及 WebSocket 后端端口不能直接从公网访问；前置入口覆盖来源 IP 转发头。
6. 设备端启用人工确认或独立强密码，只控制获得授权的设备。
7. 跨网实际建立中继会话，验证图像、输入、断线重连、正确／错误密钥及稳定性；
   只看到 TCP 连接成功或 WebSocket 101 不能算远控验收。
8. 中继按实际带宽设置限额与告警，不假定流量仍主要走 P2P。

## 四、证书与回滚

- 80 的 ACME 令牌入口不是内容网页，不提供目录列表；保留它避免影响包含多个域名的现有证书续期。
- 本次变更前已备份 nginx 配置、代理头配置和被替换的渲染器；真实备份位置放在私有部署记录。
- 若恢复到变更前：恢复备份中的渲染器与 nginx 配置，移除本次新增的无网页域名配置文件，
  执行 `nginx -t` 成功后重载。这样会重新显示原主页，须由主人明确决定，不能自动用于日常部署。
- 未修改数据库，也未部署 RustDesk 服务，因此本次回滚不涉及数据库、密钥或 RustDesk 服务。

## 五、资料

- [RustDesk Server OSS 安装指南](https://rustdesk.com/docs/en/self-host/rustdesk-server-oss/install/)
- [RustDesk 客户端配置](https://rustdesk.com/docs/en/self-host/client-configuration/)
- [RustDesk 官方服务端发布](https://github.com/rustdesk/rustdesk-server/releases)
- [RustDesk 官方 WSS 说明](https://rustdesk.com/docs/en/self-host/rustdesk-server-pro/faq/#8-add-websocket-secure-wss-support-for-the-id-server-and-relay-server-to-enable-secure-communication-for-all-platforms)
