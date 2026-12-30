#!/usr/bin/env bash
set -euo pipefail

export DISPLAY=":1"
export HOME="/home/qq"
export XDG_CONFIG_HOME="/home/qq/.config"
export XDG_DATA_HOME="/home/qq/.local/share"
export XDG_CACHE_HOME="/home/qq/.cache"
export XDG_RUNTIME_DIR="/home/qq/.run"
export DBUS_SESSION_BUS_ADDRESS="unix:path=/home/qq/.run/bus"
export ACCESSIBILITY_ENABLED="1"
export NO_AT_BRIDGE="0"

GEOMETRY="${VNC_GEOMETRY:-1024x768}"
DEPTH="${VNC_DEPTH:-16}"
MAX_OLD_SPACE="${QQ_MAX_OLD_SPACE_MB:-256}"

mkdir -p "$XDG_CONFIG_HOME/QQ" "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR" 2>/dev/null || true

# 清理异常退出后残留的 X11 / D-Bus 锁文件，防止重启失败
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 "$XDG_RUNTIME_DIR/bus" "$XDG_RUNTIME_DIR/at-spi/bus_1"

VNC_PID=""
OB_PID=""
DBUS_PID=""
ATSPI_PID=""
QQ_PID=""

cleanup() {
  if [[ -n "$QQ_PID" ]] && kill -0 "$QQ_PID" 2>/dev/null; then
    kill -TERM "$QQ_PID" 2>/dev/null || true
    wait "$QQ_PID" 2>/dev/null || true
  fi
  if [[ -n "$ATSPI_PID" ]] && kill -0 "$ATSPI_PID" 2>/dev/null; then
    kill -TERM "$ATSPI_PID" 2>/dev/null || true
  fi
  if [[ -n "$DBUS_PID" ]] && kill -0 "$DBUS_PID" 2>/dev/null; then
    kill -TERM "$DBUS_PID" 2>/dev/null || true
  fi
  if [[ -n "$OB_PID" ]] && kill -0 "$OB_PID" 2>/dev/null; then
    kill -TERM "$OB_PID" 2>/dev/null || true
  fi
  if [[ -n "$VNC_PID" ]] && kill -0 "$VNC_PID" 2>/dev/null; then
    kill -TERM "$VNC_PID" 2>/dev/null || true
  fi
  exit 0
}
trap cleanup SIGTERM SIGINT

# 固定 D-Bus session bus + AT-SPI 总线，供宿主 docker exec 无注入读取/操作无障碍树
dbus-daemon --session --address="$DBUS_SESSION_BUS_ADDRESS" --nofork --nopidfile &
DBUS_PID=$!
for _ in $(seq 1 50); do
  if [[ -S "$XDG_RUNTIME_DIR/bus" ]]; then
    break
  fi
  sleep 0.1
done

/usr/libexec/at-spi-bus-launcher --launch-immediately &
ATSPI_PID=$!

# 仅依赖宿主机 -p 127.0.0.1:<port>:5900 回环映射暴露，不对外网/局域网直开无密码 VNC
Xtigervnc :1 \
  -geometry "$GEOMETRY" \
  -depth "$DEPTH" \
  -rfbport 5900 \
  -localhost no \
  -SecurityTypes None \
  -AlwaysShared \
  -AcceptSetDesktopSize \
  -pn \
  -nolisten tcp &
VNC_PID=$!

# 等待 X11 socket 就绪
for _ in $(seq 1 50); do
  if [[ -S /tmp/.X11-unix/X1 ]]; then
    break
  fi
  sleep 0.1
done

openbox &
OB_PID=$!

sleep 0.5

echo "[linux-qq] 启动官方原版 QQ (geometry=${GEOMETRY}, depth=${DEPTH}, maxOldSpace=${MAX_OLD_SPACE}MB, AT-SPI=on)"

while true; do
  # 清理 Electron 单实例锁，确保异常重启后可正常拉起
  rm -f "$XDG_CONFIG_HOME/QQ/SingletonLock" \
        "$XDG_CONFIG_HOME/QQ/SingletonSocket" \
        "$XDG_CONFIG_HOME/QQ/SingletonCookie"

  /opt/QQ/qq \
    --user-data-dir="$XDG_CONFIG_HOME/QQ" \
    --no-sandbox \
    --disable-gpu \
    --disable-dev-shm-usage \
    --force-renderer-accessibility \
    --js-flags="--max-old-space-size=${MAX_OLD_SPACE}" &
  QQ_PID=$!

  set +e
  wait "$QQ_PID"
  EXIT_CODE=$?
  set -e
  QQ_PID=""

  echo "[linux-qq] QQ 进程退出 (code=${EXIT_CODE})，3 秒后自动重启"
  sleep 3
done
