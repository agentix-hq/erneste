#!/usr/bin/env bash
set -euo pipefail

COMPOSE_URL="${ERNESTE_COMPOSE_URL:-https://raw.githubusercontent.com/agentix-hq/erneste/main/docker-compose.yaml}"

INSTALL_DIR=""
DATA_DIR=""
PORT=""
PROXY_PORT=""
WEB_ORIGIN=""
VERSION=""
NO_START=0
NON_INTERACTIVE=0

usage() {
  cat <<'EOF'
Install Erneste with Docker Compose.

Usage:
  curl -fsSL https://raw.githubusercontent.com/agentix-hq/erneste/main/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/agentix-hq/erneste/main/install.sh | bash -s -- [options]

Options:
  --dir <path>         Directory for docker-compose.yaml and .env (default: current directory)
  --data-dir <path>    Host path for container /data volume (default: <dir>/data)
  --port <port>        Web UI / API port (default: 3001)
  --proxy-port <port>  Sandbox proxy port (default: 8080)
  --origin <url>       ERNESTE_WEB_ORIGIN (default: http://localhost:<port>)
  --version <tag>      GHCR image tag (default: latest)
  --no-start           Write files only; do not pull or start containers
  -y, --yes            Non-interactive mode (accept defaults for unset options)
  -h, --help           Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --proxy-port) PROXY_PORT="$2"; shift 2 ;;
    --origin) WEB_ORIGIN="$2"; shift 2 ;;
    --version) VERSION="$2"; shift 2 ;;
    --no-start) NO_START=1; shift ;;
    -y|--yes) NON_INTERACTIVE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

prompt_var() {
  local label="$1"
  local default_val="$2"
  local reply=""
  if [ "$NON_INTERACTIVE" -eq 0 ] && [ -r /dev/tty ]; then
    printf "%s [%s]: " "$label" "$default_val" > /dev/tty
    IFS= read -r reply < /dev/tty || true
  fi
  if [ -n "$reply" ]; then
    printf "%s" "$reply"
  else
    printf "%s" "$default_val"
  fi
}

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

read_existing_env() {
  local env_file="$1"
  local key="$2"
  if [ -f "$env_file" ]; then
    grep -E "^${key}=" "$env_file" | tail -n 1 | cut -d= -f2- | tr -d '\r' || true
  fi
}

if [ -z "$INSTALL_DIR" ]; then
  INSTALL_DIR="$(prompt_var "Install directory (for docker-compose.yaml & .env)" "$(pwd)")"
fi
mkdir -p "$INSTALL_DIR"
INSTALL_DIR="$(cd "$INSTALL_DIR" && pwd)"

if [ -z "$DATA_DIR" ]; then
  DATA_DIR="$(prompt_var "Container data directory (ERNESTE_DATA_DIR)" "${INSTALL_DIR}/data")"
fi
if [ -z "$PORT" ]; then
  PORT="$(prompt_var "Web UI / API port (ERNESTE_PORT)" "3001")"
fi
if [ -z "$PROXY_PORT" ]; then
  PROXY_PORT="$(prompt_var "Sandbox proxy port (ERNESTE_PROXY_PORT)" "8080")"
fi
if [ -z "$WEB_ORIGIN" ]; then
  WEB_ORIGIN="$(prompt_var "Public web origin (ERNESTE_WEB_ORIGIN)" "http://localhost:${PORT}")"
fi
if [ -z "$VERSION" ]; then
  VERSION="$(prompt_var "Image tag (ERNESTE_VERSION)" "latest")"
fi

mkdir -p "$DATA_DIR" 2>/dev/null || echo "Note: could not pre-create ${DATA_DIR} (Docker daemon will create it on startup)."

ENV_FILE="${INSTALL_DIR}/.env"
BETTER_AUTH_SECRET="$(read_existing_env "$ENV_FILE" "BETTER_AUTH_SECRET")"
ERNESTE_SECRET_KEY="$(read_existing_env "$ENV_FILE" "ERNESTE_SECRET_KEY")"

if [ -z "$BETTER_AUTH_SECRET" ]; then
  BETTER_AUTH_SECRET="$(gen_secret)"
fi
if [ -z "$ERNESTE_SECRET_KEY" ]; then
  ERNESTE_SECRET_KEY="$(gen_secret)"
fi

echo "Downloading docker-compose.yaml to ${INSTALL_DIR}/docker-compose.yaml..."
curl -fsSL "$COMPOSE_URL" -o "${INSTALL_DIR}/docker-compose.yaml"

umask 077
cat > "$ENV_FILE" <<EOF
ERNESTE_VERSION=${VERSION}
ERNESTE_PORT=${PORT}
ERNESTE_PROXY_PORT=${PROXY_PORT}
ERNESTE_WEB_ORIGIN=${WEB_ORIGIN}
ERNESTE_DATA_DIR=${DATA_DIR}
BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET}
ERNESTE_SECRET_KEY=${ERNESTE_SECRET_KEY}
EOF
chmod 600 "$ENV_FILE"

echo "Wrote ${ENV_FILE} (secrets auto-generated, mode 600)."

if [ "$NO_START" -eq 0 ]; then
  echo "Pulling image and starting Erneste..."
  (cd "$INSTALL_DIR" && docker compose pull && docker compose up -d)
  echo "Erneste is running at ${WEB_ORIGIN}"
else
  echo "Skipped starting containers (--no-start). Start with:"
  echo "  cd \"${INSTALL_DIR}\" && docker compose pull && docker compose up -d"
fi
