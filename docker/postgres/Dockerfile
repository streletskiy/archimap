# syntax=docker/dockerfile:1.7

FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f AS gosu
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
ADD --checksum=sha256:207a2045e890d3ca3326027c5f585733085960b401a49dbc00e3bb628c054cf8 \
    https://codeload.github.com/tianon/gosu/tar.gz/refs/tags/1.20 /tmp/gosu.tar.gz
RUN tar -xzf /tmp/gosu.tar.gz --strip-components=1 \
    && go get golang.org/x/sys@v0.44.0 \
    && CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" \
      go build -trimpath -ldflags="-s -w" -o /out/gosu .

FROM imresamu/postgis:16-3.4-bookworm@sha256:6da75969915039b7356058b4310d43fde88c275ada982c2dfee29da68445ff4d
COPY --from=gosu /out/gosu /usr/local/bin/gosu
ENV PG_VERSION=16.16-1.pgdg12+1 GOSU_VERSION=1.20
RUN apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update \
    && apt-mark hold postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --only-upgrade \
      postgresql-16=16.16-1.pgdg12+1 postgresql-client-16=16.16-1.pgdg12+1 \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/* \
    && postgres --version
