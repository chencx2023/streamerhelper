#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

mkdir -p data data/backups data/logs

# Load optional .env
if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

# Detect Python executable (supports Linux/macOS and Windows Git Bash)
if [ -x "backend/.venv/bin/python" ]; then
  PY_BIN="$ROOT_DIR/backend/.venv/bin/python"
  ALEMBIC_BIN="$ROOT_DIR/backend/.venv/bin/alembic"
elif [ -x "backend/.venv/Scripts/python.exe" ]; then
  PY_BIN="$ROOT_DIR/backend/.venv/Scripts/python.exe"
  ALEMBIC_BIN="$ROOT_DIR/backend/.venv/Scripts/alembic.exe"
else
  echo "[KernelStudio] 创建 Python 虚拟环境并安装后端依赖..."
  python3 -m venv backend/.venv || python -m venv backend/.venv
  if [ -x "backend/.venv/bin/python" ]; then
    PY_BIN="$ROOT_DIR/backend/.venv/bin/python"
    ALEMBIC_BIN="$ROOT_DIR/backend/.venv/bin/alembic"
  else
    PY_BIN="$ROOT_DIR/backend/.venv/Scripts/python.exe"
    ALEMBIC_BIN="$ROOT_DIR/backend/.venv/Scripts/alembic.exe"
  fi
  "$PY_BIN" -m pip install -r backend/requirements.txt
fi

if [ ! -d "frontend/node_modules" ]; then
  echo "[KernelStudio] 安装前端依赖..."
  (cd frontend && npm ci || npm install)
fi

# Find free ports without terminating unrelated processes (verifies real socket bindability)
find_free_port() {
  "$PY_BIN" - "$1" <<'PY'
import socket, sys
port = int(sys.argv[1])
while port < 65500:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
            print(port)
            sys.exit(0)
        except OSError:
            port += 1
sys.exit(1)
PY
}

BACKEND_PORT="$(find_free_port "${KERNELSTUDIO_PORT:-8000}")"
FRONTEND_PORT="$(find_free_port "${FRONTEND_PORT:-3000}")"

export KERNELSTUDIO_HOST="127.0.0.1"
export KERNELSTUDIO_PORT="$BACKEND_PORT"
export BACKEND_INTERNAL_URL="http://127.0.0.1:${BACKEND_PORT}"
export KERNELSTUDIO_ALLOWED_ORIGINS="http://127.0.0.1:${FRONTEND_PORT},http://localhost:${FRONTEND_PORT}"

echo "[KernelStudio] 执行数据库迁移 (alembic upgrade head)..."
(cd backend && "$ALEMBIC_BIN" upgrade head)

if [ ! -d "frontend/.next" ]; then
  echo "[KernelStudio] 构建前端生产包..."
  (cd frontend && npm run build)
fi

echo "[KernelStudio] 启动后端 FastAPI -> http://127.0.0.1:${BACKEND_PORT}"
(cd backend && "$PY_BIN" -m uvicorn app.main:app --host 127.0.0.1 --port "$BACKEND_PORT" > "$ROOT_DIR/data/logs/backend.log" 2>&1) &
BACKEND_PID=$!

echo "[KernelStudio] 启动前端 Next.js -> http://127.0.0.1:${FRONTEND_PORT}"
(cd frontend && BACKEND_INTERNAL_URL="$BACKEND_INTERNAL_URL" npx next start -H 127.0.0.1 -p "$FRONTEND_PORT" > "$ROOT_DIR/data/logs/frontend.log" 2>&1) &
FRONTEND_PID=$!

cat > "$ROOT_DIR/data/runtime.env" <<EOF
BACKEND_PID=${BACKEND_PID}
FRONTEND_PID=${FRONTEND_PID}
BACKEND_PORT=${BACKEND_PORT}
FRONTEND_PORT=${FRONTEND_PORT}
EOF

# Wait for health check
echo "[KernelStudio] 等待服务健康检查..."
for _ in $(seq 1 30); do
  if "$PY_BIN" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:${BACKEND_PORT}/api/health', timeout=2)" 2>/dev/null \
     && "$PY_BIN" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:${FRONTEND_PORT}/', timeout=2)" 2>/dev/null; then
    echo "============================================================"
    echo " 爆点内核工坊 KernelStudio 2.0 已就绪！"
    echo " 访问地址: http://127.0.0.1:${FRONTEND_PORT}"
    echo " 后端健康: http://127.0.0.1:${BACKEND_PORT}/api/health"
    echo " 停止服务: ./stop.sh"
    echo "============================================================"
    exit 0
  fi
  sleep 1
done

echo "[KernelStudio] 启动超时，请检查 data/logs/backend.log 与 data/logs/frontend.log"
exit 1
