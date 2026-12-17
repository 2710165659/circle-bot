FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund --replace-registry-host=always
COPY . .
RUN npm run build \
    && npm pkg delete dependencies.vue \
    && npm prune --omit=dev --omit=peer --no-audit --no-fund

FROM debian:bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json /app/docker-entrypoint.sh ./
EXPOSE 3000 48000
CMD ["sh", "docker-entrypoint.sh"]
