#!/bin/sh
set -e
export PORT=${PORT:-7890}

# 컨테이너가 root 로 시작했고 비root(node) 사용자로 필요한 파일에 접근할 수 있으면 권한을 낮춰 실행한다.
# 기존 설치(마운트한 키·인증서·로그 폴더의 소유자가 root 등)가 접근 불가이면 예전처럼 root 로 실행한다.
# RUN_AS_ROOT=1 이면 항상 root 로 실행한다.
RUNNER=""
if [ "$(id -u)" = "0" ] && [ "${RUN_AS_ROOT}" != "1" ]; then
  if command -v su-exec >/dev/null 2>&1; then
    RUNNER="su-exec node"
  elif command -v gosu >/dev/null 2>&1; then
    RUNNER="gosu node"
  fi
fi

can_read() { $RUNNER sh -c 'test -r "$1"' _ "$1"; }
# 파일이 있으면 그 파일을, 없으면 상위 폴더를 쓸 수 있어야 한다.
can_write() {
  if [ -e "$1" ]; then $RUNNER sh -c 'test -w "$1"' _ "$1"; else $RUNNER sh -c 'test -w "$1"' _ "$(dirname "$1")"; fi
}

drop_ok() {
  [ -n "$RUNNER" ] || return 1
  # 환경변수로 경로를 알 수 없으면(예: .env 파일만 사용) 안전하게 root 유지
  [ -n "$JWT_PRIVATE_KEY_PATH" ] && [ -n "$JWT_PUBLIC_KEY_PATH" ] && [ -n "$TLS_CERT" ] && [ -n "$TLS_KEY" ] || return 1
  can_read "$JWT_PRIVATE_KEY_PATH" && can_read "$JWT_PUBLIC_KEY_PATH" && can_read "$TLS_CERT" && can_read "$TLS_KEY" || return 1
  # 토큰 파일은 개인키와 같은 폴더(또는 JWT_TOKEN_PATH)에 쓴다.
  can_write "${JWT_TOKEN_PATH:-$(dirname "$JWT_PRIVATE_KEY_PATH")/token.txt}" || return 1
  [ -z "$LOG_DIR" ] || can_write "$LOG_DIR" || return 1
  can_write "${AGENT_DB_PATH:-agent.db}" || return 1
  return 0
}

if drop_ok; then
  echo "run_app: running as non-root user (node)"
  exec $RUNNER node ${NODE_OPTIONS} dist/src/index.js
fi

if [ "$(id -u)" = "0" ] && [ "${RUN_AS_ROOT}" != "1" ]; then
  echo "run_app: WARNING running as root (mounted key/cert/log paths are not accessible to the node user). Fix the ownership of the mounted files to uid 1000 to run as non-root."
fi
exec node ${NODE_OPTIONS} dist/src/index.js
