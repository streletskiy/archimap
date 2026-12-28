# syntax=docker/dockerfile:1.7

FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f AS gosu
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
ADD --checksum=sha256:207a2045e890d3ca3326027c5f585733085960b401a49dbc00e3bb628c054cf8 \
    https://codeload.github.com/tianon/gosu/tar.gz/refs/tags/1.20 /tmp/gosu.tar.gz
RUN tar -xzf /tmp/gosu.tar.gz --strip-components=1 \
    && go get golang.org/x/sys@v0.51.0 \
    && CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" \
      go build -trimpath -ldflags="-s -w" -o /out/gosu .

FROM postgres:19-alpine3.25@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8 AS base
RUN apk upgrade --no-cache \
    && apk add --no-cache gmp geos proj json-c libxml2 pcre2 protobuf-c libstdc++

FROM base AS postgis
# The application stores vector geometry. Omit the unused GDAL raster dependency tree.
RUN apk add --no-cache build-base perl pkgconf gmp-dev geos-dev proj-dev json-c-dev libxml2-dev \
    pcre2-dev protobuf-c-dev protobuf-c gettext-dev
ADD --checksum=sha256:2ea6a877939b9c9dcaad640d588f47e3e691b65df2159bfea55d5c910a213aad \
    https://download.osgeo.org/postgis/source/postgis-3.7.1.tar.gz /tmp/postgis.tar.gz
WORKDIR /src
RUN tar xzf /tmp/postgis.tar.gz --strip-components=1 \
    && ./configure --without-raster --without-sfcgal --with-pgconfig=/usr/local/bin/pg_config \
    && make -j2 with_llvm=no \
    && make install with_llvm=no DESTDIR=/stage

# Existing databases include this extension, distributed separately since PostGIS 3.7.
ADD --checksum=sha256:c33cfbfb40785db8754a36be66060e8d023773e7e1be8fb8a622bb3c48db9f54 \
    https://download.osgeo.org/postgis/source/postgis_tiger_geocoder/postgis_tiger_geocoder-2025.2.tar.gz /tmp/tiger.tar.gz
WORKDIR /tiger
RUN tar xzf /tmp/tiger.tar.gz --strip-components=1 \
    && make install DESTDIR=/stage

FROM base
COPY --from=gosu /out/gosu /usr/local/bin/gosu
COPY --from=postgis /stage/usr/local/ /usr/local/
