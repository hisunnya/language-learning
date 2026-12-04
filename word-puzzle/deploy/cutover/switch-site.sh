#!/usr/bin/env bash
# 把旧站点切成「我们搬家啦」提示页（切走），或者撤销（切回正常站点）。
#
#   sudo bash word-puzzle/deploy/cutover/switch-site.sh --url https://新网址/ --on
#   sudo bash word-puzzle/deploy/cutover/switch-site.sh --on      # 撤销：恢复原来的站点
#
# 做的事：
#   1. 用 prepare-cutover-page.py 生成提示页（单文件，自带样式和脚本）
#   2. 换掉 nginx 的站点配置：所有路径都显示提示页，接口返回 503（不再接受写入）
#   3. 停掉后端（切走之后旧站不再处理任何请求）
#
# 安全：
#   * 原配置先备份到 /var/backups/lexica-cutover-<时间>/，--off 按备份原样恢复
#   * nginx -t 不过就不换配置
#   * --on 必须同时给 --url（要跳到哪儿）
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PAGE_DIR=/var/www/lexica-cutover
BACKUP_ROOT=/var/backups
TARGET_URL=""
MODE=""
CONF_DIR=/etc/nginx/conf.d
# 站点入口的配置（整站都在这些文件里；dev-vm 和家里的容器布局一样）
SITE_CONF_NAMES=(lingua-grove.conf word-puzzle-family.conf word-puzzle-family-lan.conf)

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --url) TARGET_URL="${2:-}"; shift 2 ;;
    --on) MODE="on"; shift ;;
    --off) MODE="off"; shift ;;
    *) die "看不懂的参数：$1" ;;
  esac
done
[[ -n "$MODE" ]] || die "要给 --on（切走）或 --off（撤销）"

[[ "$(id -u)" -eq 0 ]] || die "请用 sudo 运行"
command -v nginx >/dev/null 2>&1 || die "找不到 nginx"
command -v python3 >/dev/null 2>&1 || die "找不到 python3"

if [[ "$MODE" == "on" ]]; then
  [[ -n "$TARGET_URL" ]] || die "切走要写明跳到哪个新址：--url https://新网址/"
  [[ "$TARGET_URL" =~ ^https://[A-Za-z0-9.-]+/?$ ]] || die "--url 只能是 https 的网站根地址：$TARGET_URL"
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$BACKUP_ROOT/lexica-cutover-$STAMP"

# ---- 备份现有配置 ----
mkdir -p "$BACKUP_DIR"
had_conf=0
for name in "${SITE_CONF_NAMES[@]}"; do
  if [[ -f "$CONF_DIR/$name" ]]; then
    cp -a "$CONF_DIR/$name" "$BACKUP_DIR/$name"
    had_conf=1
  fi
done
[[ "$had_conf" -eq 1 ]] || die "在 $CONF_DIR 里找不到站点配置（${SITE_CONF_NAMES[*]}），不确定该换哪一份"
# 记下原来监听哪些地址，撤销时照着还原
nginx -T 2>/dev/null | grep -E '^\s*listen ' | sed 's/^\s*//' | sort -u > "$BACKUP_DIR/listen.txt" || true
# 后端服务原来是什么状态，撤销时照着恢复
for unit in word-puzzle word-puzzle-family lexica-watchdog.timer; do
  if systemctl list-unit-files "$unit" >/dev/null 2>&1 && systemctl cat "$unit" >/dev/null 2>&1; then
    printf '%s %s %s\n' "$unit" "$(systemctl is-active "$unit" 2>/dev/null || echo unknown)" \
      "$(systemctl is-enabled "$unit" 2>/dev/null || echo unknown)" >> "$BACKUP_DIR/units.txt"
  fi
done
say "原配置已备份到 $BACKUP_DIR"

if [[ "$MODE" == "off" ]]; then
  [[ -d "$BACKUP_DIR" ]] || die "没有可用的备份"
  # 找最近一次备份
  latest="$(ls -1dt "$BACKUP_ROOT"/lexica-cutover-* 2>/dev/null | head -1)"
  [[ -n "$latest" ]] || die "找不到备份目录：$BACKUP_ROOT/lexica-cutover-*"
  say "用 $latest 恢复原配置"
  for name in "${SITE_CONF_NAMES[@]}"; do
    if [[ -f "$latest/$name" ]]; then
      install -m 0644 "$latest/$name" "$CONF_DIR/$name"
    else
      rm -f "$CONF_DIR/$name"
    fi
  done
  if [[ -f "$latest/units.txt" ]]; then
    while read -r unit active enabled; do
      case "$enabled" in enabled|disabled) ;; *) continue ;; esac
      systemctl enable "$unit" >/dev/null 2>&1 || true
      systemctl disable "$unit" >/dev/null 2>&1 || true
      [[ "$enabled" == "enabled" ]] && systemctl enable "$unit" >/dev/null 2>&1
      case "$active" in
        active) systemctl start "$unit" ;;
        inactive) systemctl stop "$unit" ;;
      esac
    done < "$latest/units.txt"
  fi
  nginx -t || die "nginx 配置检查失败：请手动处理 $CONF_DIR"
  systemctl reload nginx
  say "已恢复原来的站点配置"
  exit 0
fi

# ---- 切走：生成提示页并换配置 ----
say "生成提示页（跳到 $TARGET_URL）"
install -d -m 0755 "$PAGE_DIR"
PAGE_FILE="$PAGE_DIR/index.html"
rm -f "$PAGE_FILE"
python3 "$REPO_DIR/word-puzzle/deploy/cloud/prepare-cutover-page.py" "$PAGE_FILE" \
  --url "$TARGET_URL" --enable

# 从原配置里取出监听地址和站点名，替换前后对外地址不变
read -r -a LISTENS < <(grep -E '^\s*listen ' "$BACKUP_DIR"/lingua-grove.conf 2>/dev/null | sed 's/^\s*listen //; s/;$//' | sort -u)
[[ "${#LISTENS[@]}" -gt 0 ]] || LISTENS=("80")
SERVER_NAME="$(grep -E '^\s*server_name ' "$BACKUP_DIR"/lingua-grove.conf 2>/dev/null | head -1 | sed 's/^\s*server_name //; s/;$//')"
[[ -n "$SERVER_NAME" ]] || SERVER_NAME="_"

TEMPLATE="$REPO_DIR/word-puzzle/deploy/cutover/nginx-cutover.conf"
LISTEN_BLOCK=""
for addr in "${LISTENS[@]}"; do
  LISTEN_BLOCK+="    listen $addr;"$'\n'
done
CONF="$CONF_DIR/lingua-grove.conf"
sed -e "s|@NGINX_PORT@|${LISTENS[0]##*:}|g" \
    -e "s|@SERVER_NAME@|$SERVER_NAME|g" \
    -e "s|@PAGE_DIR@|$PAGE_DIR|g" \
    "$TEMPLATE" > "$CONF.tmp.$$"
# 模板里的 listen 行换成实际监听的地址
awk -v block="$LISTEN_BLOCK" '
  /^\s*listen 127\.0\.0\.1:@NGINX_PORT@;/ { printf "%s", block; next }
  { print }
' "$CONF.tmp.$$" > "$CONF.new.$$" && mv "$CONF.new.$$" "$CONF.tmp.$$"

# 其余站点配置（容器的公网/内网入口）一起撤掉，避免两套入口同时对外
for name in word-puzzle-family.conf word-puzzle-family-lan.conf; do
  [[ -f "$CONF_DIR/$name" ]] && mv "$CONF_DIR/$name" "$BACKUP_DIR/$name.disabled"
done

if ! nginx -t; then
  rm -f "$CONF.tmp.$$"
  for name in "${SITE_CONF_NAMES[@]}"; do
    [[ -f "$BACKUP_DIR/$name" ]] && install -m 0644 "$BACKUP_DIR/$name" "$CONF_DIR/$name"
  done
  die "nginx 配置检查失败；已恢复原样"
fi
mv "$CONF.tmp.$$" "$CONF"
systemctl reload nginx

say "停掉后端（旧站不再处理任何请求）"
for unit in word-puzzle word-puzzle-family; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
  fi
done
if systemctl cat lexica-watchdog.timer >/dev/null 2>&1; then
  systemctl disable --now lexica-watchdog.timer >/dev/null 2>&1 || true
  systemctl stop lexica-watchdog.service >/dev/null 2>&1 || true
fi

say "完成。现在旧网址会显示「我们搬家啦」，并自动跳到 $TARGET_URL"
echo "    提示页：$PAGE_FILE"
echo "    撤销：sudo bash word-puzzle/deploy/cutover/switch-site.sh --off"
