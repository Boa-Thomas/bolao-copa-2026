#!/usr/bin/env bash
#
# Bolão Copa 2026 — instalação na LXC (Debian/Ubuntu).
# Rode DE DENTRO da pasta do projeto, como root:
#     sudo bash deploy/setup.sh
#
set -euo pipefail

APP_DIR="/opt/bolao"
SERVICE="bolao"
RUN_USER="bolao"
NODE_MAJOR="20"

log() { printf "\033[1;32m==>\033[0m %s\n" "$*"; }
err() { printf "\033[1;31mERRO:\033[0m %s\n" "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || err "rode como root (sudo)."

# Caminho do projeto = pasta que contém este script (.. a partir de deploy/)
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$SRC_DIR/server/server.js" ] || err "rode a partir da pasta do projeto (server/server.js não encontrado)."

# --- Node.js ---
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -lt 18 ]; then
  log "Instalando Node.js ${NODE_MAJOR}.x via NodeSource..."
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
else
  log "Node.js já presente: $(node -v)"
fi
# Toolchain para compilar better-sqlite3 caso não haja binário pré-compilado
apt-get install -y python3 make g++ rsync >/dev/null 2>&1 || true

# --- Usuário de serviço ---
if ! id "$RUN_USER" >/dev/null 2>&1; then
  log "Criando usuário de sistema '$RUN_USER'..."
  useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$RUN_USER"
fi

# --- Copiar arquivos ---
log "Copiando projeto para $APP_DIR..."
mkdir -p "$APP_DIR" "$APP_DIR/data"
rsync -a --delete \
  --exclude node_modules \
  --exclude '.git' \
  --exclude 'data/*.db' --exclude 'data/*.db-shm' --exclude 'data/*.db-wal' \
  "$SRC_DIR"/ "$APP_DIR"/

# --- Dependências ---
log "Instalando dependências (produção)..."
cd "$APP_DIR"
if [ -f package-lock.json ]; then
  npm ci --omit=dev
else
  npm install --omit=dev
fi

# --- .env (gera ADMIN_TOKEN se não existir) ---
if [ ! -f "$APP_DIR/.env" ]; then
  TOKEN="$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')"
  log "Gerando $APP_DIR/.env com ADMIN_TOKEN novo..."
  cat > "$APP_DIR/.env" <<EOF
PORT=3000
HOST=127.0.0.1
ADMIN_TOKEN=${TOKEN}
BOLAO_DB=${APP_DIR}/data/bolao.db
BOLAO_SEED=${APP_DIR}/data/matches.seed.json
PTS_EXACT=10
PTS_OUTCOME=5
EOF
  chmod 640 "$APP_DIR/.env"
else
  log ".env já existe — mantido."
fi

chown -R "$RUN_USER:$RUN_USER" "$APP_DIR"

# --- systemd ---
log "Instalando serviço systemd..."
install -m 644 "$APP_DIR/deploy/bolao.service" "/etc/systemd/system/${SERVICE}.service"
systemctl daemon-reload
systemctl enable --now "$SERVICE"

sleep 1
systemctl --no-pager --full status "$SERVICE" || true

echo
log "Pronto! App rodando em http://127.0.0.1:3000"
echo "    Token de admin:"
grep '^ADMIN_TOKEN=' "$APP_DIR/.env" | sed 's/^/        /'
echo
echo "  Expor na tailnet (HTTPS) com:"
echo "        tailscale serve --bg 3000"
echo "  Depois acesse: https://<nome-da-lxc>.<sua-tailnet>.ts.net"
echo "  Admin:         .../admin.html"
