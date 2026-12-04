#!/usr/bin/env bash
# 把旧站点切成「我们搬家啦」提示页（切走），或者撤销（切回正常站点）。
#
#   sudo bash word-puzzle/deploy/cutover/switch-site.sh --url https://新网址/ --on
#   sudo bash word-puzzle/deploy/cutover/switch-site.sh --off     # 撤销：恢复原来的站点
#
# 做的事：
#   1. 用 prepare-cutover-page.py 生成提示页（单文件，自带样式和脚本）
#   2. 换掉 nginx 的站点配置：所有路径都显示提示页，接口返回 503（不再接受写入）
#   3. 停掉后端（切走之后旧站不再处理任何请求）
#
# 站点入口可能不止一个配置文件：宿主机布局有 lingua-grove.conf；容器布局只有
# word-puzzle-family.conf（公网入口）和 word-puzzle-family-lan.conf（内网入口）。
# 脚本把现有入口的 listen / server_name 全部抄进切换配置，所以每个入口都会显示提示页。
#
# 安全：
#   * 原配置先备份到 /var/backups/lexica-cutover-<时间>/，--off 按备份原样恢复
#   * nginx -t 不过就不换配置
#   * --on 必须同时给 --url（要跳到哪儿）
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PAGE_DIR="${LEXICA_CUTOVER_PAGE_DIR:-/var/www/lexica-cutover}"
BACKUP_ROOT="${LEXICA_CUTOVER_BACKUP_ROOT:-/var/backups}"
TARGET_URL=""
MODE=""
CONF_DIR="${LEXICA_CUTOVER_CONF_DIR:-/etc/nginx/conf.d}"
# 站点入口的配置（整站都在这些文件里；容器和宿主机的布局都覆盖到）
SITE_CONF_NAMES=(lingua-grove.conf word-puzzle-family.conf word-puzzle-family-lan.conf)
# 切换配置写成这个文件名；原来没有它的话，--off 会把它删掉
CUTOVER_CONF_NAME=lingua-grove.conf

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
command -v curl >/dev/null 2>&1 || die "找不到 curl"

if [[ "$MODE" == "on" ]]; then
  [[ -n "$TARGET_URL" ]] || die "切走要写明跳到哪个新址：--url https://新网址/"
  [[ "$TARGET_URL" =~ ^https://[A-Za-z0-9.-]+/?$ ]] || die "--url 只能是 https 的网站根地址：$TARGET_URL"
fi

# 备份里原本有没有这个配置：有清单看清单，老备份（没有清单）看备份目录里有没有同名文件
had_conf() {
  local dir="$1" name="$2"
  if [[ -f "$dir/conf-names.txt" ]]; then
    grep -qxF "$name" "$dir/conf-names.txt"
  else
    [[ -f "$dir/$name" ]]
  fi
}

if [[ "$MODE" == "off" ]]; then
  # 只从包含完整原始入口配置的备份中恢复；撤销时不能先创建一个空的新备份。
  latest=""
  for candidate in "$BACKUP_ROOT"/lexica-cutover-*; do
    [[ -f "$candidate/complete" ]] || continue
    [[ -f "$candidate/conf-names.txt" || -f "$candidate/lingua-grove.conf" ]] || continue
    latest="$candidate"
  done
  [[ -n "$latest" ]] || die "找不到完整的原始站点配置备份：$BACKUP_ROOT/lexica-cutover-*"
  say "用 $latest 恢复原配置"
  install -d -m 0755 "$CONF_DIR"
  for name in "${SITE_CONF_NAMES[@]}"; do
    if had_conf "$latest" "$name"; then
      [[ -f "$latest/$name" ]] || die "备份 $latest 里缺少 ${name}，无法原样恢复"
      install -m 0644 "$latest/$name" "$CONF_DIR/$name"
    else
      rm -f "$CONF_DIR/$name"      # 原来没有这个文件（例如切换时才建的入口配置）
    fi
  done
  if [[ -f "$latest/units.txt" ]]; then
    while read -r unit active enabled; do
      case "$enabled" in enabled|disabled) ;; *) continue ;; esac
      if [[ "$enabled" == "enabled" ]]; then
        systemctl enable "$unit" >/dev/null
      else
        systemctl disable "$unit" >/dev/null
      fi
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

# ---- 备份现有配置 ----
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$BACKUP_ROOT/lexica-cutover-$STAMP"
mkdir -m 0755 "$BACKUP_DIR"
: > "$BACKUP_DIR/conf-names.txt"
for name in "${SITE_CONF_NAMES[@]}"; do
  if [[ -f "$CONF_DIR/$name" ]]; then
    cp -a "$CONF_DIR/$name" "$BACKUP_DIR/$name"
    printf '%s\n' "$name" >> "$BACKUP_DIR/conf-names.txt"
  fi
done
[[ -s "$BACKUP_DIR/conf-names.txt" ]] || die "在 $CONF_DIR 里找不到站点配置（${SITE_CONF_NAMES[*]}），不确定该换哪一份"
for unit in word-puzzle word-puzzle-family lexica-watchdog.timer; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    active="$(systemctl is-active "$unit" 2>/dev/null || true)"
    enabled="$(systemctl is-enabled "$unit" 2>/dev/null || true)"
    printf '%s %s %s\n' "$unit" "${active:-unknown}" "${enabled:-unknown}" >> "$BACKUP_DIR/units.txt"
  fi
done
touch "$BACKUP_DIR/complete"
say "原配置已备份到 $BACKUP_DIR"

# ---- 切走：生成提示页并换配置 ----
say "生成提示页（跳到 ${TARGET_URL}）"
install -d -m 0755 "$PAGE_DIR"
PAGE_FILE="$PAGE_DIR/index.html"
rm -f "$PAGE_FILE"
python3 "$REPO_DIR/word-puzzle/deploy/cloud/prepare-cutover-page.py" "$PAGE_FILE" \
  --url "$TARGET_URL" --enable

# 从备份里的入口配置抄出所有监听地址和站点名，替换前后对外地址不变
LISTENS=()
SEEN=" "
SERVER_NAME=""
for name in "${SITE_CONF_NAMES[@]}"; do
  [[ -f "$BACKUP_DIR/$name" ]] || continue
  while read -r spec; do
    spec="${spec%% *}"                       # listen 443 ssl default_server → 只留地址部分
    [[ -n "$spec" ]] || continue
    case "$SEEN" in *" $spec "*) continue ;; esac
    SEEN="$SEEN$spec "
    LISTENS+=("$spec")
  done < <(grep -E '^[[:space:]]*listen[[:space:]]' "$BACKUP_DIR/$name" \
             | sed -e 's/^[[:space:]]*listen[[:space:]]*//' -e 's/;[[:space:]]*$//')
  if [[ -z "$SERVER_NAME" ]]; then
    SERVER_NAME="$(grep -E '^[[:space:]]*server_name[[:space:]]' "$BACKUP_DIR/$name" | head -1 \
                   | sed -e 's/^[[:space:]]*server_name[[:space:]]*//' -e 's/;[[:space:]]*$//')"
  fi
done
[[ "${#LISTENS[@]}" -gt 0 ]] || die "备份的入口配置里没有 listen 指令：$BACKUP_DIR"
[[ -n "$SERVER_NAME" ]] || SERVER_NAME="_"
SERVER_HOST="${SERVER_NAME%% *}"
say "入口：${LISTENS[*]}（站点名 ${SERVER_HOST}）"

TEMPLATE="$REPO_DIR/word-puzzle/deploy/cutover/nginx-cutover.conf"
CONF="$CONF_DIR/$CUTOVER_CONF_NAME"
{
  printf 'server {\n'
  for addr in "${LISTENS[@]}"; do
    printf '    listen %s;\n' "$addr"
  done
  printf '    server_name %s;\n' "$SERVER_NAME"
  awk '
    /^server[[:space:]]*\{/ { in_server=1; next }
    in_server && /^[[:space:]]*listen[[:space:]]/ { next }
    in_server && /^[[:space:]]*server_name[[:space:]]/ { next }
    in_server && /^}/ { exit }
    in_server { print }
  ' "$TEMPLATE" | sed -e "s|@PAGE_DIR@|$PAGE_DIR|g"
  printf '}\n'
} > "$CONF.tmp.$$"

# 其余站点配置（容器的公网/内网入口）一起撤掉，避免两套入口同时对外
DISABLED=()
for name in "${SITE_CONF_NAMES[@]}"; do
  [[ "$name" == "$CUTOVER_CONF_NAME" ]] && continue
  if [[ -f "$CONF_DIR/$name" ]]; then
    mv "$CONF_DIR/$name" "$BACKUP_DIR/$name.disabled"
    DISABLED+=("$name")
  fi
done

restore_site_config() {
  for name in "${SITE_CONF_NAMES[@]}"; do
    if [[ -f "$BACKUP_DIR/$name" ]]; then
      install -m 0644 "$BACKUP_DIR/$name" "$CONF_DIR/$name"
    else
      rm -f "$CONF_DIR/$name"
    fi
  done
  for name in "${DISABLED[@]}"; do
    if [[ -f "$BACKUP_DIR/$name.disabled" ]]; then
      mv "$BACKUP_DIR/$name.disabled" "$CONF_DIR/$name"
    fi
  done
  nginx -t || die "恢复配置检查失败；请手动处理 $CONF_DIR"
  systemctl reload nginx || die "恢复原配置后 nginx 重载失败；请检查 nginx"
}

if ! install -m 0644 "$CONF.tmp.$$" "$CONF"; then
  rm -f "$CONF.tmp.$$"
  restore_site_config
  die "写入切换配置失败；已恢复原样"
fi
if ! nginx -t; then
  rm -f "$CONF.tmp.$$"
  restore_site_config
  die "nginx 配置检查失败；已恢复原样"
fi
rm -f "$CONF.tmp.$$"
if ! systemctl reload nginx; then
  restore_site_config
  die "nginx 重载切换配置失败；已恢复原样"
fi

# 每个入口都要真的显示提示页、旧接口都要返回 503，否则就是没切干净
probe() {
  local spec="$1" addr port base body="" code="" attempt
  if [[ "$spec" =~ ^\[([^]]+)\]:([0-9]+)$ ]]; then
    addr="[${BASH_REMATCH[1]}]"; port="${BASH_REMATCH[2]}"
    [[ "$addr" == "[::]" ]] && addr="[::1]"
  elif [[ "$spec" =~ ^([0-9.]+):([0-9]+)$ ]]; then
    addr="${BASH_REMATCH[1]}"; port="${BASH_REMATCH[2]}"
    [[ "$addr" == "0.0.0.0" ]] && addr="127.0.0.1"
  elif [[ "$spec" =~ ^[0-9]+$ ]]; then
    addr="127.0.0.1"; port="$spec"
  else
    warn "跳过看不懂的 listen：$spec"
    return 0
  fi
  base="http://$addr:$port"
  for attempt in {1..10}; do
    if body="$(curl --noproxy '*' -fsS --max-time 8 -H "Host: $SERVER_HOST" "$base/")" \
      && [[ "$body" == *'data-redirect-enabled="true"'* ]]; then
      break
    fi
    sleep 1
  done
  [[ "$body" == *'data-redirect-enabled="true"'* ]] || { warn "$base/ 没有返回提示页"; return 1; }
  for attempt in {1..10}; do
    if code="$(curl --noproxy '*' -sS --max-time 8 -o /dev/null -w '%{http_code}' \
        -H "Host: $SERVER_HOST" "$base/word-puzzle/api/health")" && [[ "$code" == "503" ]]; then
      break
    fi
    sleep 1
  done
  [[ "$code" == "503" ]] || { warn "$base/word-puzzle/api/health 应返回 503，实际返回 ${code:-无}"; return 1; }
  say "OK $base 显示提示页，旧接口返回 503"
  return 0
}

for spec in "${LISTENS[@]}"; do
  probe "$spec" || {
    restore_site_config
    die "跳转页未从预期入口返回（listen ${spec}，Host ${SERVER_HOST}）；已恢复原样"
  }
done

say "停掉后端（旧站不再处理任何请求）"
for unit in word-puzzle word-puzzle-family; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    systemctl disable --now "$unit" >/dev/null || die "无法停止并禁用 $unit"
  fi
done
if systemctl cat lexica-watchdog.timer >/dev/null 2>&1; then
  systemctl disable --now lexica-watchdog.timer >/dev/null || die "无法停止并禁用看门狗"
  if systemctl cat lexica-watchdog.service >/dev/null 2>&1; then
    systemctl stop lexica-watchdog.service >/dev/null || die "无法停止看门狗服务"
  fi
fi

say "完成。现在旧网址会显示「我们搬家啦」，并自动跳到 $TARGET_URL"
echo "    提示页：$PAGE_FILE"
echo "    撤销：sudo bash word-puzzle/deploy/cutover/switch-site.sh --off"
