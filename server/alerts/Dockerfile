# Built from the repository's main folder:  docker build -f server/alerts/Dockerfile .
FROM oven/bun:1.3-slim
WORKDIR /app
COPY server/market.ts server/market.ts
COPY src/engine/rules.js src/engine/rules.js
COPY server/alerts server/alerts
USER bun
CMD ["bun", "server/alerts/main.ts"]
