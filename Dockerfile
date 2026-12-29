# syntax=docker/dockerfile:1
ARG NODE_VERSION=24.24.0
ARG ALPINE_VERSION=3.24

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS build
RUN npm install --global pnpm@12.31.0
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline \
 && pnpm build \
 && pnpm --filter @artefacts/server --prod --legacy deploy /app

FROM alpine:${ALPINE_VERSION} AS tools
ARG TYPST_VERSION=0.15.1
ARG TYPST_SHA256_AMD64=a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c
ARG TYPST_SHA256_ARM64=5aa8d74a3d906e60ea12a66ac2f37f8eef1b14cbad7182a745e393a10c23dcee
ARG PDFJS_VERSION=6.4.299
ARG TARGETARCH=amd64
WORKDIR /tools
RUN apk add --no-cache curl unzip xz \
 && case "${TARGETARCH}" in arm64) arch=aarch64 sha="${TYPST_SHA256_ARM64}" ;; *) arch=x86_64 sha="${TYPST_SHA256_AMD64}" ;; esac \
 && curl -fsSL -o typst.tar.xz "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-${arch}-unknown-linux-musl.tar.xz" \
 && echo "${sha}  typst.tar.xz" | sha256sum -c \
 && tar -xJf typst.tar.xz --strip-components=1 \
 && curl -fsSL -o pdfjs.zip "https://github.com/mozilla/pdf.js/releases/download/v${PDFJS_VERSION}/pdfjs-${PDFJS_VERSION}-dist.zip" \
 && unzip -q pdfjs.zip -d /pdfjs \
 && find /pdfjs -name '*.map' -delete \
 && rm -f /pdfjs/web/compressed.tracemonkey-pldi-09.pdf /pdfjs/web/debugger.*

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION}
RUN mkdir /data && chown node:node /data
COPY --from=tools /tools/typst /usr/local/bin/typst
COPY --from=tools /pdfjs /usr/share/pdfjs
COPY --from=build /app /app
COPY --from=build /src/apps/web/dist /usr/share/artefacts
WORKDIR /app
USER node
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    WEB_DIR=/usr/share/artefacts \
    PDFJS_DIR=/usr/share/pdfjs
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s CMD wget -qO /dev/null http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "dist/main.js"]
