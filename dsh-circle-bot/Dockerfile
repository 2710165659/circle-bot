FROM node:24-bookworm-slim AS plugins
WORKDIR /opt/dsh
COPY . .
RUN npm ci --omit=dev --no-audit --no-fund --replace-registry-host=always

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash build-essential ca-certificates curl git python3 python3-dev python3-venv ripgrep unzip \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/python
ENV PATH="/opt/python/bin:${PATH}" NODE_ENV=production
COPY --from=plugins /usr/local/bin/node /usr/local/bin/node
COPY --from=plugins /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
COPY --from=plugins /usr/local/include/node /usr/local/include/node
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
ARG TARGETARCH
RUN set -eu; \
    case "$TARGETARCH" in \
        amd64) arch=x64; checksum=70d236dbd346e969a3d2abe507343eb07419be494ff40fd117cad44c619465d5 ;; \
        arm64) arch=aarch64; checksum=64e176a6cdcfdaa7f25a604ed2be62587d81dfe1e048608302384da1c4063703 ;; \
        *) exit 1 ;; \
    esac; \
    asset="RubyMetric/chsrc/releases/download/v0.2.7/chsrc-$arch-linux"; \
    curl -fsSL --connect-timeout 10 "https://github.com/$asset" -o /usr/local/bin/chsrc \
        || curl -fsSL --retry 3 "https://gitee.com/$asset" -o /usr/local/bin/chsrc; \
    echo "$checksum  /usr/local/bin/chsrc" | sha256sum -c -; \
    chmod +x /usr/local/bin/chsrc; \
    chsrc set npm npmmirror; \
    chsrc set pip tuna
COPY --from=plugins /opt/dsh /opt/dsh
ENV TZ=Asia/Shanghai DSH_HOME=/data/dsh-home CIRCLE_DATA_DIR=/data
RUN ln -snf /usr/share/zoneinfo/Asia/Shanghai /etc/localtime && echo Asia/Shanghai > /etc/timezone
WORKDIR /workspace
HEALTHCHECK --interval=30s --start-period=60s --start-interval=3s --timeout=5s --retries=3 CMD ["node", "/opt/dsh/healthcheck.mjs"]
CMD ["sh", "/opt/dsh/docker-entrypoint.sh"]
