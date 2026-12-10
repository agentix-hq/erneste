# syntax=docker/dockerfile:1

# --- Stage 1: Install dependencies & build Web UI ---
FROM oven/bun:1-debian AS builder
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/acp-bridge/package.json ./packages/acp-bridge/package.json
COPY packages/connector/package.json ./packages/connector/package.json
COPY packages/mcp-gateway/package.json ./packages/mcp-gateway/package.json
COPY packages/sandbox/package.json ./packages/sandbox/package.json
COPY packages/shared/package.json ./packages/shared/package.json

RUN bun install --frozen-lockfile

COPY . .
RUN bun run --cwd apps/web build

# --- Stage 2: All-in-one runtime (API Server + Static Web UI + Docker CLI) ---
FROM oven/bun:1-debian AS runtime
WORKDIR /app

# Install Docker CLI so Erneste can manage harness sandboxes via mounted /var/run/docker.sock
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl docker.io \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package.json /app/bun.lock ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /data/workspaces /data/agents

ENV NODE_ENV=production \
    PORT=3001 \
    ERNESTE_DB_PATH=/data/erneste.sqlite \
    ERNESTE_WEB_DIST=/app/apps/web/dist \
    ERNESTE_WORKSPACE=/data/workspaces \
    ERNESTE_AGENT_WORKSPACE_ROOT=/data/agents \
    ERNESTE_PROXY_BIND_HOST=0.0.0.0 \
    ERNESTE_PROXY_URL=http://host.docker.internal:8080

EXPOSE 3001 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3001/api/health || exit 1

CMD ["bun", "run", "/app/apps/server/src/index.ts"]
