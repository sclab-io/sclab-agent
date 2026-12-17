# 멀티아키(linux/amd64, linux/arm64) 이미지.
# amd64 는 종전과 같은 alpine(musl) 베이스, arm64 는 debian trixie(glibc, gcc 14) 베이스를 쓴다(bookworm 의 gcc 12 는 node-addon-api 컴파일 실패).
# @sap/hana-client 는 musl 이면 아키텍처와 무관하게 x86_64 alpine 바이너리만 고르므로(arm64 alpine 용 prebuilt 없음)
# arm64 + alpine 에서는 npm install(checkbuild.js)이 실패한다. glibc 에서는 linuxaarch64 prebuilt 를 쓴다.
# BuildKit 은 TARGETARCH 에 맞는 stage 만 빌드한다.
#
# 두 단계로 나눈다: build 단계에서만 컴파일러·개발 도구로 의존성을 설치하고,
# 최종 이미지에는 실행에 필요한 것(운영 의존성, dist, unixODBC)만 복사한다.
ARG TARGETARCH

# ---- build 단계 ----
FROM node:26-alpine AS build-amd64
RUN apk add --no-cache \
      python3 \
      build-base \
      sqlite-dev \
      linux-headers unixodbc unixodbc-dev

FROM node:26-trixie-slim AS build-arm64
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      python3 \
      build-essential \
      libsqlite3-dev \
      unixodbc unixodbc-dev \
    && rm -rf /var/lib/apt/lists/*

FROM build-${TARGETARCH} AS build
WORKDIR /app
COPY . .
# 개발 의존성은 설치하지 않는다(dist 는 CI 에서 미리 빌드해 둔 것을 사용).
RUN npm install --omit=dev

# ---- 실행 단계 ----
FROM node:26-alpine AS runtime-amd64
RUN apk add --no-cache unixodbc su-exec

FROM node:26-trixie-slim AS runtime-arm64
RUN apt-get update \
    && apt-get install -y --no-install-recommends unixodbc gosu \
    && rm -rf /var/lib/apt/lists/*

FROM runtime-${TARGETARCH}
WORKDIR /app
COPY --from=build /app /app
# run_app.sh 가 접근 가능한 경우에만 node(비root) 사용자로 낮춰 실행하므로 /app, /data 를 node 가 쓸 수 있게 한다.
RUN mkdir -p /data/logs /data/cert /data/jwt \
    && chown -R node:node /app /data \
    && chmod +x ./run_app.sh

# EXPOSE LISTEN PORT
EXPOSE 7890

# ENTRY POINT
ENTRYPOINT ["/bin/sh", "run_app.sh"]
