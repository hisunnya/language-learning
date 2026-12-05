#!/usr/bin/env bash
# 工作站准备官方 zip 和 Patina hbbs，校验后传入；不改网站、DNS、SSH、防火墙或安全组。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
die() { echo "[x] $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "请以 root 运行"
DOMAIN="${RD_DOMAIN:-}"
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || die "RD_DOMAIN 缺失或格式无效"
[[ $# -eq 2 && -f "$1" && -f "$2" ]] || die "参数应为官方服务端 1.1.16 zip 和 Patina 0.1.2 hbbs"
command -v python3 >/dev/null
[[ -x /usr/lib/systemd/systemd-socket-proxyd ]] || die "缺少 systemd-socket-proxyd"
case "$(uname -m)" in
  x86_64) ARCH=amd64; SHA=0565c41affe6c3f409b0bddfaf5a24ccbf3f64f5f8e3fec250b69a0d5f6bdbcf; HBBS_SHA=388b2b79eedb7ec7b13019dba1c226319c3ff3f3464fe33f12c2baf5f331cd31 ;;
  aarch64) ARCH=arm64v8; SHA=6a4ae3c5ca257a4278ded72fd17eb2ca4eeb0356a5425e63a3e7fcb0ec6c155c; HBBS_SHA=8a56f8c3a6d13466528d5b0352a19024a4227975ac4fb57b94a1fdbb222c1d94 ;;
  *) die "只验证了 amd64 和 arm64" ;;
esac
printf '%s  %s\n' "$SHA" "$1" | sha256sum -c -
printf '%s  %s\n' "$HBBS_SHA" "$2" | sha256sum -c -
TOTAL="${RD_TOTAL_MBPS:-100}"
SINGLE="${RD_SINGLE_MBPS:-20}"
LIMITS="$(python3 - "$TOTAL" "$SINGLE" <<'PY'
import math
import sys
total, single = map(float, sys.argv[1:])
if not all(math.isfinite(x) and x > 0 for x in (total, single)) or single > total:
    sys.exit("带宽必须是正数，且单会话不超过总计")
# 上游参数名为 Mb/s，实际单位却是 1024*1024 bit/s。
print(f"TOTAL_BANDWIDTH={total * 1_000_000 / 1048576}")
print(f"SINGLE_BANDWIDTH={single * 1_000_000 / 1048576}")
print(f"LIMIT_SPEED={single * 1_000_000 / 1048576}")
PY
)"
if ! getent passwd rustdesk >/dev/null; then
  useradd --system --user-group --home-dir /var/lib/rustdesk-server --shell /usr/sbin/nologin rustdesk
fi
install -d -m 0700 -o rustdesk -g rustdesk /var/lib/rustdesk-server
install -d -m 0755 /opt/rustdesk-server/1.1.16 /opt/rustdesk-server/patina-0.1.2 /etc/rustdesk
python3 - "$1" "$ARCH" <<'PY'
from pathlib import Path
import sys
import zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    for name in ("hbbs", "hbbr"):
        path = Path("/opt/rustdesk-server/1.1.16") / name
        data = archive.read(f"{sys.argv[2]}/{name}")
        if path.exists():
            if path.read_bytes() != data:
                sys.exit(f"已有二进制与官方版本不一致：{path}")
        else:
            path.write_bytes(data)
        path.chmod(0o755)
PY
if [[ -e /opt/rustdesk-server/patina-0.1.2/hbbs ]]; then
  cmp -s "$2" /opt/rustdesk-server/patina-0.1.2/hbbs || die "已有 Patina 二进制与校验版本不一致"
else
  install -m 0755 "$2" /opt/rustdesk-server/patina-0.1.2/hbbs
fi
umask 077
printf 'RD_RELAY=%s:21117\nALWAYS_USE_RELAY=Y\nWS_REGISTER=Y\n%s\n' "$DOMAIN" "$LIMITS" > /etc/rustdesk/server.env
# hbbs 启动时要求中继域名可解析；仅在它的挂载命名空间映射到同机 hbbr，不改系统或公网 DNS。
printf '127.0.0.1 localhost %s\n::1 localhost\n' "$DOMAIN" > /etc/rustdesk/hosts
chmod 0644 /etc/rustdesk/hosts
cat > /etc/systemd/system/rustdesk-hbbs.service <<'UNIT'
[Unit]
Description=RustDesk ID server (isolated network)
After=local-fs.target

[Service]
User=rustdesk
Group=rustdesk
WorkingDirectory=/var/lib/rustdesk-server
EnvironmentFile=/etc/rustdesk/server.env
ExecStart=/opt/rustdesk-server/patina-0.1.2/hbbs -k _ -r ${RD_RELAY}
Restart=on-failure
RestartSec=3
UMask=0077
PrivateNetwork=yes
BindReadOnlyPaths=/etc/rustdesk/hosts:/etc/hosts
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/rustdesk-server
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=256M
TasksMax=128

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/rustdesk-hbbr.service <<'UNIT'
[Unit]
Description=RustDesk relay (isolated network)
Requires=rustdesk-hbbs.service
After=rustdesk-hbbs.service
JoinsNamespaceOf=rustdesk-hbbs.service
PartOf=rustdesk-hbbs.service

[Service]
User=rustdesk
Group=rustdesk
WorkingDirectory=/var/lib/rustdesk-server
EnvironmentFile=/etc/rustdesk/server.env
ExecStartPre=/usr/bin/test -s /var/lib/rustdesk-server/id_ed25519.pub
ExecStart=/opt/rustdesk-server/1.1.16/hbbr -k _
Restart=on-failure
RestartSec=3
UMask=0077
PrivateNetwork=yes
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/rustdesk-server
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=512M
TasksMax=128

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/rustdesk-ws@.socket <<'UNIT'
[Unit]
Description=RustDesk loopback WebSocket socket %i

[Socket]
ListenStream=127.0.0.1:%i
NoDelay=true

[Install]
WantedBy=sockets.target
UNIT
cat > /etc/systemd/system/rustdesk-ws@.service <<'UNIT'
[Unit]
Description=RustDesk WebSocket namespace bridge %i
Requires=rustdesk-hbbs.service rustdesk-hbbr.service
After=rustdesk-hbbs.service rustdesk-hbbr.service
JoinsNamespaceOf=rustdesk-hbbs.service
PartOf=rustdesk-hbbs.service rustdesk-hbbr.service

[Service]
User=rustdesk
Group=rustdesk
ExecStart=/usr/lib/systemd/systemd-socket-proxyd 127.0.0.1:%i
PrivateNetwork=yes
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
Restart=on-failure
RestartSec=3
UNIT
chmod 0644 /etc/systemd/system/rustdesk-hbbs.service /etc/systemd/system/rustdesk-hbbr.service \
  /etc/systemd/system/rustdesk-ws@.socket /etc/systemd/system/rustdesk-ws@.service
systemctl daemon-reload
systemctl enable rustdesk-hbbs.service rustdesk-hbbr.service rustdesk-ws@{21118,21119}.socket
systemctl restart rustdesk-hbbs.service
for attempt in {1..15}; do
  [[ ! -s /var/lib/rustdesk-server/id_ed25519.pub ]] || break
  sleep 1
done
[[ -s /var/lib/rustdesk-server/id_ed25519 && -s /var/lib/rustdesk-server/id_ed25519.pub ]] || die "密钥生成失败，请检查 journalctl -u rustdesk-hbbs"
systemctl start rustdesk-hbbr.service rustdesk-ws@{21118,21119}.socket
systemctl is-active rustdesk-hbbs.service rustdesk-hbbr.service rustdesk-ws@{21118,21119}.socket
install -m 0644 "$HERE/rustdesk-wss.inc" /etc/nginx/rustdesk-wss.inc
printf '%s\n' "$DOMAIN" > /etc/nginx/lexica-rustdesk-domain
chmod 0644 /etc/nginx/lexica-rustdesk-domain
install -m 0755 "$HERE/rustdesk-monitor.py" /opt/rustdesk-server/rustdesk-monitor.py
cat > /etc/systemd/system/rustdesk-monitor.service <<'UNIT'
[Unit]
Description=RustDesk health and bandwidth journal alerts
Requires=rustdesk-hbbs.service rustdesk-hbbr.service
After=rustdesk-hbbs.service rustdesk-hbbr.service
JoinsNamespaceOf=rustdesk-hbbs.service

[Service]
Type=oneshot
User=rustdesk
Group=rustdesk
EnvironmentFile=/etc/rustdesk/server.env
ExecStart=/usr/bin/python3 /opt/rustdesk-server/rustdesk-monitor.py
PrivateNetwork=yes
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
RuntimeDirectory=rustdesk-monitor
RuntimeDirectoryPreserve=yes
TimeoutStartSec=20
UNIT
cat > /etc/systemd/system/rustdesk-monitor.timer <<'UNIT'
[Unit]
Description=Check RustDesk every minute

[Timer]
OnBootSec=90
OnUnitActiveSec=60

[Install]
WantedBy=timers.target
UNIT
chmod 0644 /etc/systemd/system/rustdesk-monitor.service /etc/systemd/system/rustdesk-monitor.timer
systemctl daemon-reload
systemctl start rustdesk-monitor.service
systemctl enable --now rustdesk-monitor.timer
echo "服务已安装；还需用现有 WP_DOMAIN / WP_EXTRA_DOMAINS 运行 render-nginx.sh，检查配置后才启用公网 WSS。"
