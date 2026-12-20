#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_FILE="$ROOT_DIR/data/runtime.env"

if [ ! -f "$RUNTIME_FILE" ]; then
  echo "[KernelStudio] 未找到运行记录 data/runtime.env，无需停止。"
  exit 0
fi

# shellcheck disable=SC1090
source "$RUNTIME_FILE"

stop_pid() {
  local pid="$1"
  local label="$2"
  if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    echo "[KernelStudio] 已停止 ${label} (PID ${pid})"
  fi
}

stop_pid "${FRONTEND_PID:-}" "前端服务"
stop_pid "${BACKEND_PID:-}" "后端服务"
rm -f "$RUNTIME_FILE"
echo "[KernelStudio] 服务已安全停止（未触碰任何无关进程）。"
