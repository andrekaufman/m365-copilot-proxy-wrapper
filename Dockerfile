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

COPY patches/ /tmp/patches/

# Fails the build if any expected upstream anchor no longer matches.
RUN node /tmp/patches/citations.mjs \
 && node /tmp/patches/entity-links.mjs \
 && node /tmp/patches/attachment-quota.mjs \
 && node /tmp/patches/login-offscreen-email.mjs \
 && node /tmp/patches/login-skip-proofup.mjs

RUN pnpm install --frozen-lockfile
RUN pnpm build

# Exercise patched session and proxy handlers with fake frames, without auth or network.
COPY tests/citations.test.ts packages/core/src/wrapper-citations.test.ts
COPY tests/entity-links.test.ts packages/core/src/wrapper-entity-links.test.ts
COPY tests/login-offscreen-email.test.ts packages/core/src/wrapper-login-offscreen-email.test.ts
COPY tests/login-skip-proofup.test.ts packages/core/src/wrapper-login-skip-proofup.test.ts
RUN pnpm exec vitest run \
    packages/core/src/wrapper-citations.test.ts \
    packages/core/src/wrapper-entity-links.test.ts \
    packages/core/src/wrapper-login-offscreen-email.test.ts \
    packages/core/src/wrapper-login-skip-proofup.test.ts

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
