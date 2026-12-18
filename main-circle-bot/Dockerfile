FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund --replace-registry-host=always
COPY . .
RUN npm run build \
    && npm pkg delete dependencies.vue \
    && npm prune --omit=dev --omit=peer --no-audit --no-fund

FROM debian:bookworm-slim
ENV NODE_ENV=production CIRCLE_DATA_DIR=/data CIRCLE_PROVIDER_DIR=/data/providers
WORKDIR /app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
EXPOSE 3000
HEALTHCHECK --interval=10s --start-period=30s --start-interval=2s --timeout=5s --retries=5 CMD ["node", "dist/server/healthcheck.js"]
CMD ["node", "dist/server/index.js"]
