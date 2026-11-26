FROM node:24-bookworm AS build

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable \
 && corepack prepare pnpm@10.32.1 --activate

WORKDIR /src

ARG UPSTREAM_REF=main

RUN git init . \
 && git remote add origin https://github.com/cramt/m365-copilot-proxy.git \
 && git fetch --depth=1 origin "${UPSTREAM_REF}" \
 && git checkout --detach FETCH_HEAD

COPY patch-citations.mjs /tmp/patch-citations.mjs
COPY patch-attachment-quota.mjs /tmp/patch-attachment-quota.mjs

# Fails the build if our expected upstream anchors no longer match.
RUN node /tmp/patch-citations.mjs
RUN node /tmp/patch-attachment-quota.mjs

RUN pnpm install --frozen-lockfile
RUN pnpm build

# Exercise the patched session with fake M365 frames, without auth or network.
COPY tests/session-citations.test.ts packages/core/src/wrapper-citations.test.ts
RUN pnpm exec vitest run packages/core/src/wrapper-citations.test.ts
COPY tests/attachment-quota.test.ts /tmp/attachment-quota.test.ts
RUN node -e 'const fs = require("node:fs"); fs.writeFileSync("packages/proxy-lib/src/wrapper-attachment-quota.test.ts", fs.readFileSync("packages/proxy-lib/src/streaming.test.ts", "utf8") + "\n" + fs.readFileSync("/tmp/attachment-quota.test.ts", "utf8"));'
RUN pnpm exec vitest run packages/proxy-lib/src/wrapper-attachment-quota.test.ts


FROM node:24-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable \
 && corepack prepare pnpm@10.32.1 --activate

WORKDIR /app

COPY --from=build /src /app

ENV CHROMIUM_PATH=/usr/bin/chromium \
    NITRO_HOST=0.0.0.0 \
    HOST=0.0.0.0 \
    PORT=4141 \
    M365_NO_INTERACTIVE=1

EXPOSE 4141

CMD ["pnpm", "run", "proxy", "4141"]
