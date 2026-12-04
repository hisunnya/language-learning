#!/usr/bin/env bash
# 在家庭 PVE 宿主机运行；默认只检查。--apply --yes 才覆盖云端，并让家庭后端保持停止。
set -euo pipefail
umask 077

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CTID="${LEXICA_CTID:-}"
CLOUD="${CLOUD_SSH:-}"
if [[ -f "$REPO/deploy.local.env" ]]; then
  while IFS='=' read -r key value || [[ -n "$key" ]]; do
    value="${value%$'\r'}"; value="${value//\"/}"
    case "$key" in
      LEXICA_CTID) [[ -n "$CTID" ]] || CTID="$value" ;;
      CLOUD_SSH) [[ -n "$CLOUD" ]] || CLOUD="$value" ;;
    esac
  done < "$REPO/deploy.local.env"
fi
die() { echo "[x] $*" >&2; exit 1; }
APPLY=0; YES=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --yes) YES=1 ;;
    *) die "用法：bash sync-home-to-cloud.sh [--apply --yes]" ;;
  esac
done
[[ "$APPLY" == "$YES" ]] || die "覆盖必须同时给 --apply --yes；默认只检查"
[[ "$CTID" =~ ^[0-9]+$ ]] || die "deploy.local.env 要有 LEXICA_CTID=容器编号"
[[ "$CLOUD" =~ ^[A-Za-z0-9_][A-Za-z0-9._@:-]*$ ]] || die "deploy.local.env 要有 CLOUD_SSH=云服务器SSH目标"
[[ $(id -u) -eq 0 ]] || die "请在家庭 PVE 宿主机上用 root 运行"
for cmd in pct ssh scp flock sha256sum; do command -v "$cmd" >/dev/null || die "缺少 $cmd"; done
exec 9>/run/lock/lexica-home-cutover.lock
flock -n 9 || die "已有一次家庭迁移正在运行"

SSH=(ssh -o BatchMode=yes -o ConnectTimeout=20 -o ClearAllForwardings=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3)
cloud() { "${SSH[@]}" "$CLOUD" "$@"; }
home() { pct exec "$CTID" -- "$@"; }
WORK="$(mktemp -d /var/tmp/lexica-transfer.XXXXXXXX)"
STAGE=""; REMOTE=""; HOME_STOPPED=0; APPLY_STARTED=0; SUCCESS=0
WATCHDOG_ACTIVE=0; WATCHDOG_ENABLED=0; HOME_ENABLED=0
cleanup() {
  local code=$?
  trap - EXIT
  if [[ "$HOME_STOPPED" == 1 && "$SUCCESS" == 0 ]]; then
    if [[ "$APPLY_STARTED" == 0 ]]; then
      if [[ "$HOME_ENABLED" == 1 ]]; then
        home systemctl enable word-puzzle-family || echo "[!] 家庭服务开机启动恢复失败" >&2
      fi
      if [[ "$WATCHDOG_ENABLED" == 1 ]]; then
        home systemctl enable lexica-watchdog.timer || echo "[!] 家庭看门狗开机启动恢复失败" >&2
      fi
      home systemctl start word-puzzle-family || echo "[!] 家庭服务恢复失败，请手动检查" >&2
      if [[ "$WATCHDOG_ACTIVE" == 1 ]]; then
        home systemctl start lexica-watchdog.timer || echo "[!] 家庭看门狗恢复失败" >&2
      fi
    else
      echo "[!] 云端覆盖已开始，结果可能不确定：家庭服务保持停止。先核对云端及回滚快照，再决定恢复家庭服务。" >&2
    fi
  fi
  [[ -z "$STAGE" ]] || home rm -rf -- "$STAGE" || echo "[!] 容器临时备份清理失败：$STAGE" >&2
  if [[ -n "$REMOTE" ]]; then
    if [[ "$APPLY_STARTED" == 1 && "$SUCCESS" == 0 ]]; then
      echo "[!] 云端临时备份保留待核对：${REMOTE}（确认迁移已结束后再清理）" >&2
    else
      cloud "rm -rf -- '$REMOTE'" || echo "[!] 云端临时备份清理失败：$REMOTE" >&2
    fi
  fi
  rm -rf -- "$WORK"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "==> 检查连接和已安装的迁移工具"
home test -e /var/lib/word-puzzle-family/.lexica-data
home systemctl is-active --quiet word-puzzle-family || die "家庭后端不在运行：先检查服务状态"
cloud "test -x /srv/word-puzzle-family/deploy/cloud/migrate-data.sh"
cloud "grep -q -- '--recordings-dir' /srv/word-puzzle-family/deploy/cloud/migrate-data.sh" \
  || die "云端迁移工具太旧：请先部署本次代码（不要同步数据）"
STAGE_RESULT="$(home runuser -u wpfamily -- mktemp -d /backup/cloud-transfer.XXXXXXXX)"
[[ "$STAGE_RESULT" =~ ^/backup/cloud-transfer\.[A-Za-z0-9]+$ ]] || die "容器临时目录无效"
STAGE="$STAGE_RESULT"

if [[ "$APPLY" == 1 ]]; then
  echo "==> 正式切换：停止家庭看门狗和后端，防止最终备份后再有写入"
  if home systemctl is-active --quiet lexica-watchdog.timer; then WATCHDOG_ACTIVE=1; fi
  if home systemctl is-enabled --quiet word-puzzle-family; then HOME_ENABLED=1; fi
  if home systemctl is-enabled --quiet lexica-watchdog.timer; then WATCHDOG_ENABLED=1; fi
  HOME_STOPPED=1
  home systemctl disable word-puzzle-family lexica-watchdog.timer
  home systemctl stop lexica-watchdog.timer lexica-watchdog.service word-puzzle-family
  if home systemctl is-active --quiet word-puzzle-family; then die "家庭后端没有停止"; fi
fi

echo "==> 备份数据库和朗读录音（题库、账号、权限、成绩、上传词表都在数据库里）"
home runuser -u wpfamily -- python3 /srv/word-puzzle-family/deploy/cloud/dbcheck.py \
  snapshot /var/lib/word-puzzle-family/app.db "$STAGE/app.db" >/dev/null
home runuser -u wpfamily -- mkdir "$STAGE/recordings"
if home test -d /var/lib/word-puzzle-family/recordings; then
  home runuser -u wpfamily -- cp -a /var/lib/word-puzzle-family/recordings/. "$STAGE/recordings/"
fi
home runuser -u wpfamily -- python3 /srv/word-puzzle-family/deploy/cloud/dbcheck.py \
  recordings "$STAGE/app.db" "$STAGE/recordings" >/dev/null
home runuser -u wpfamily -- tar czf "$STAGE/data.tgz" -C "$STAGE" app.db recordings
if [[ "$APPLY" == 1 ]]; then
  HOME_ARCHIVE="/backup/cloud-cutover-$(date +%Y%m%d_%H%M%S).tgz"
  home runuser -u wpfamily -- cp "$STAGE/data.tgz" "$HOME_ARCHIVE"
  echo "    家庭最终备份保留在容器：$HOME_ARCHIVE"
fi
pct pull "$CTID" "$STAGE/data.tgz" "$WORK/data.tgz"
HASH="$(sha256sum "$WORK/data.tgz")"; HASH="${HASH%% *}"
REMOTE_RESULT="$(cloud "umask 077; mkdir -p /root/migration; mktemp -d /root/migration/home-transfer.XXXXXXXX")"
[[ "$REMOTE_RESULT" =~ ^/root/migration/home-transfer\.[A-Za-z0-9]+$ ]] || die "云端临时目录无效"
REMOTE="$REMOTE_RESULT"
scp -q -o BatchMode=yes -o ConnectTimeout=20 -o ClearAllForwardings=yes \
  "$WORK/data.tgz" "$CLOUD:$REMOTE/data.tgz"
cloud "set -eu; echo '$HASH  $REMOTE/data.tgz' | sha256sum -c -; tar xzf '$REMOTE/data.tgz' -C '$REMOTE'"
ARGS=""
if [[ "$APPLY" == 1 ]]; then
  APPLY_STARTED=1
  ARGS="--apply"
fi
cloud "bash /srv/word-puzzle-family/deploy/cloud/migrate-data.sh '$REMOTE/app.db' --recordings-dir '$REMOTE/recordings' $ARGS"
if [[ "$APPLY" == 1 ]]; then
  SUCCESS=1
  echo "==> 云端覆盖完成；家庭后端和看门狗保持停止，并取消开机启动。nginx / Funnel 未修改，跳转页未启用。"
  echo "    请用家庭原账号在云端验证登录、权限、成绩和录音。不要再运行家庭 deploy-all（它会重新启用服务）。"
else
  echo "==> 检查完成，云端数据未修改，家庭服务照常运行。"
  echo "    决定正式切换时才运行：bash sync-home-to-cloud.sh --apply --yes"
fi
