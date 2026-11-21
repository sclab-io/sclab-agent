# 멀티아키(linux/amd64, linux/arm64) 이미지.
# amd64 는 종전과 같은 alpine(musl) 베이스, arm64 는 debian trixie(glibc, gcc 14) 베이스를 쓴다(bookworm 의 gcc 12 는 node-addon-api 컴파일 실패).
# @sap/hana-client 는 musl 이면 아키텍처와 무관하게 x86_64 alpine 바이너리만 고르므로(arm64 alpine 용 prebuilt 없음)
# arm64 + alpine 에서는 npm install(checkbuild.js)이 실패한다. glibc 에서는 linuxaarch64 prebuilt 를 쓴다.
# BuildKit 은 TARGETARCH 에 맞는 stage 만 빌드한다.
ARG TARGETARCH

FROM node:26-alpine AS base-amd64
# unixODBC 및 기타 필요 패키지 설치
RUN apk add --no-cache \
      python3 \
      build-base \
      sqlite-dev \
      linux-headers unixodbc unixodbc-dev

FROM node:26-trixie-slim AS base-arm64
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      python3 \
      build-essential \
      libsqlite3-dev \
      unixodbc unixodbc-dev \
    && rm -rf /var/lib/apt/lists/*

FROM base-${TARGETARCH}

COPY . ./app

WORKDIR /app

RUN mkdir -p /data/logs /data/cert /data/jwt
RUN chmod +x ./run_app.sh
RUN npm install

# EXPOSE LISTEN PORT
EXPOSE 7890

# ENTRY POINT
ENTRYPOINT ["/bin/sh", "run_app.sh"]
