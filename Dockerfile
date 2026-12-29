# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ARG RUNTIME_BASE_IMAGE=runtime-base

FROM ${NODE_IMAGE} AS osmium-configure

ARG OSMIUM_VERSION=1.19.0
ARG OSMIUM_SHA256=192713eef894735cf2d0dbeed3f8def67c067198e553de01d4a1f14417a64019
RUN apk add --no-cache build-base cmake curl boost-dev libosmium-dev protozero-dev nlohmann-json \
    expat-dev bzip2-dev zlib-dev lz4-dev \
  && curl --fail --location --retry 3 \
    "https://codeload.github.com/osmcode/osmium-tool/tar.gz/refs/tags/v${OSMIUM_VERSION}" -o /tmp/osmium.tar.gz \
  && echo "${OSMIUM_SHA256}  /tmp/osmium.tar.gz" | sha256sum -c - \
  && mkdir /tmp/osmium-src \
  && tar -xzf /tmp/osmium.tar.gz --strip-components=1 -C /tmp/osmium-src \
  && cmake -S /tmp/osmium-src -B /tmp/osmium-build -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF

FROM osmium-configure AS osmium-build
RUN cmake --build /tmp/osmium-build --parallel 2 \
  && install -D /tmp/osmium-build/src/osmium /usr/local/bin/osmium \
  && strip /usr/local/bin/osmium

FROM ${NODE_IMAGE} AS deps

RUN apk add --no-cache python3 make g++
WORKDIR /app
RUN npm install --global npm@12.2.3

COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci --omit=dev

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS frontend-deps

WORKDIR /app/frontend
RUN npm install --global npm@12.2.3

COPY frontend/package*.json ./
COPY frontend/vendor ./vendor
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci

FROM --platform=$BUILDPLATFORM frontend-deps AS frontend-runtime-deps

WORKDIR /app/frontend
RUN npm prune --omit=dev

FROM --platform=$BUILDPLATFORM frontend-deps AS frontend-build

WORKDIR /app
ARG BUILD_SHA
ARG BUILD_DESCRIBE
ARG BUILD_LATEST_TAG

# Install the backend production tree in the build-platform stage so tsx/esbuild
# always matches the architecture that runs the version-generation step.
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci --omit=dev --ignore-scripts

COPY scripts ./scripts
COPY src/lib ./src/lib
COPY legal ./legal
COPY frontend ./frontend
RUN BUILD_SHA="${BUILD_SHA}" BUILD_DESCRIBE="${BUILD_DESCRIBE}" BUILD_LATEST_TAG="${BUILD_LATEST_TAG}" node --import tsx scripts/generate-version.ts \
  && npm --prefix frontend run build \
  && node -e "require('fs').writeFileSync('frontend/build/package.json', '{\"type\":\"module\"}\n')"

FROM ${NODE_IMAGE} AS runtime-base

WORKDIR /app
RUN rm -rf /usr/local/lib/node_modules/npm \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx \
  && apk upgrade --no-cache \
  && apk add --no-cache aria2 'busybox>=1.37.0-r35' ca-certificates docker-cli 'sqlite-libs>=3.54.1-r1' zlib \
    boost-program_options libbz2 libexpat libstdc++ lz4-libs
COPY --from=osmium-build /usr/local/bin/osmium /usr/local/bin/osmium
RUN osmium --version

RUN mkdir -p /app/data/cache

FROM ${NODE_IMAGE} AS manby-build

ARG TARGETARCH
RUN apk add --no-cache curl \
  && case "$TARGETARCH" in \
       amd64) arch=x86_64; sha=99f9498373bb3daefbaed695f1be1e4b065b27d3ba23b3c4de9942bf61d53ac6 ;; \
       arm64) arch=aarch64; sha=299a3141846e5ddb020b49de6f3f9cf05798bf1e1d08d6d9e566c24db7145a8a ;; \
       *) echo "Unsupported Manby architecture: $TARGETARCH" >&2; exit 1 ;; \
     esac \
  && curl --fail --location --retry 3 \
    "https://github.com/birkskyum/manby/releases/download/v0.2.22/manby-${arch}-unknown-linux-musl.tar.gz" -o /tmp/manby.tar.gz \
  && echo "${sha}  /tmp/manby.tar.gz" | sha256sum -c - \
  && mkdir /tmp/manby \
  && tar -xzf /tmp/manby.tar.gz --strip-components=1 -C /tmp/manby \
  && install -D /tmp/manby/manby /usr/local/bin/manby \
  && install -Dm644 /tmp/manby/LICENSE.md /usr/local/share/doc/manby/LICENSE.md \
  && install -Dm644 /tmp/manby/NOTICE.md /usr/local/share/doc/manby/NOTICE.md

FROM ${NODE_IMAGE} AS geo-build

RUN apk add --no-cache cargo build-base pkgconf geos-dev
WORKDIR /geo
COPY native/archimap-geo/Cargo.toml native/archimap-geo/Cargo.lock ./
COPY native/archimap-geo/src ./src
RUN --mount=type=cache,target=/root/.cargo/registry,sharing=locked \
  cargo build --locked --release -j 2

FROM ${RUNTIME_BASE_IMAGE} AS native-runtime

RUN apk add --no-cache geos
COPY --from=manby-build /usr/local/bin/manby /usr/local/bin/manby
COPY --from=manby-build /usr/local/share/doc/manby /usr/local/share/doc/manby
COPY --from=geo-build /geo/target/release/archimap-geo /usr/local/bin/archimap-geo
RUN manby --version && archimap-geo --version
ENV MANBY_BIN=/usr/local/bin/manby ARCHIMAP_GEO_BIN=/usr/local/bin/archimap-geo

FROM native-runtime AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=frontend-runtime-deps /app/frontend/node_modules ./frontend/node_modules
COPY server.ts ./server.ts
COPY server.sveltekit.ts ./server.sveltekit.ts
COPY db ./db
COPY scripts ./scripts
COPY workers ./workers
COPY src ./src
COPY --from=frontend-build /app/frontend/build ./frontend/build
COPY frontend/static ./frontend/static
COPY --from=frontend-build /app/src/lib/version.generated.json ./src/lib/version.generated.json

EXPOSE 3252

RUN chown node:node /app/data /app/data/cache
USER node

CMD ["node", "--import", "tsx", "scripts/runtime-start.ts"]
