FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
# Linux 服务使用 mssql/tedious；msnodesqlv8 仅供 Windows 管理脚本使用，不编译其原生模块。
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund

COPY . .

# Mapbox Token 可选，未传入时前端显示配置提示；数据库及上游 API 密钥在运行时注入。
ARG VITE_MAPBOX_ACCESS_TOKEN=
ARG APP_BUILD_MODE=commercial
RUN if [ "$APP_BUILD_MODE" = "pilot" ]; then \
      VITE_MAPBOX_ACCESS_TOKEN="$VITE_MAPBOX_ACCESS_TOKEN" npm run build:pilot; \
    else \
      VITE_MAPBOX_ACCESS_TOKEN="$VITE_MAPBOX_ACCESS_TOKEN" npm run build:commercial; \
    fi \
    && npm prune --omit=dev \
    && npm cache clean --force

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    APP_MODE=commercial \
    HOST=0.0.0.0 \
    PORT=8787 \
    CLAIMS_DATA_ENVIRONMENT=production \
    CLAIMS_DATABASE_PROVIDER=sqlserver \
    CLAIMS_SQLSERVER_ENCRYPT=true \
    CLAIMS_SQLSERVER_TRUST_SERVER_CERTIFICATE=false

COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/shared ./shared
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/public/maps/regions.json ./public/maps/regions.json
RUN mkdir -p data/private && chown -R node:node data

USER node
RUN node --import tsx -e "require('mssql'); console.log('mssql/tedious 和 TypeScript 运行时加载成功');"
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health', { signal: AbortSignal.timeout(3000) }).then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1));"

CMD ["node", "--import", "tsx", "server/index.ts"]
