# sclab-agent

## requirement

* node.js 26 (LTS) (verified on 22 and 26)

## installation

Before running the agent, ensure that `unixODBC` is installed on your system. This library is required for ODBC database connectivity.

### .env

create .env file and paste this env vars

~~~bash
#LOG_DIR="./logs"
PORT=7890
#NODE_ENV=development
NODE_ENV=production
LOG_LEVEL=debug

# TOKEN
SECRET_KEY=sclab-agent-key
JWT_PRIVATE_KEY_PATH=./jwt/jwtRS256.key
JWT_PUBLIC_KEY_PATH=./jwt/jwtRS256.key.pub
# 시작할 때 발급한 토큰은 로그가 아니라 파일(기본: 개인키와 같은 폴더의 token.txt, 데이터 조회 전용은 token-api.txt)에 저장된다.
#JWT_TOKEN_PATH=./jwt/token.txt
# 새로 발급하는 토큰에 만료를 붙이려면 지정(예: 30d). 이미 발급한 토큰에는 영향 없음.
#JWT_EXPIRES_IN=30d
# 예전처럼 토큰을 로그에도 출력하려면 1 (권장하지 않음)
#LOG_TOKEN=1

# SSL
TLS_CERT=./cert/cert.pem
TLS_KEY=./cert/privkey.pem

# Agent Managed DB Path
AGENT_DB_PATH="agent.db"
# 설정하면 agent.db 에 저장되는 접속정보(DB·SSH·MQTT 비밀번호 등)를 암호화한다. 기존 평문 항목은 시작할 때 자동으로 암호화된다.
# 이 값을 잃어버리면 저장된 접속정보를 읽을 수 없으니 안전한 곳에 따로 보관할 것. 암호화를 끄려면 먼저 항목을 다시 등록해야 한다.
#AGENT_DB_ENCRYPTION_KEY=

# 접속을 받을 주소 제한(기본: 모든 주소). 리버스 프록시 뒤에서 쓰면 127.0.0.1 권장
#LISTEN_HOST=127.0.0.1
# 접속 주소 검사: 메타데이터(169.254.x.x) 주소는 기본 차단. 예전처럼 허용하려면 ALLOW_METADATA_HOSTS=1
#ALLOW_METADATA_HOSTS=1
# 사설망·루프백까지 차단하려면 BLOCK_PRIVATE_HOSTS=1, 허용할 호스트만 지정하려면 HOST_ALLOWLIST=db1.example.com,10.0.*
#BLOCK_PRIVATE_HOSTS=1
#HOST_ALLOWLIST=
# 접근 로그에 쿼리스트링까지 남기려면 1
#LOG_QUERY=1
# /api 오류 응답에 DB 오류 상세를 포함하려면 1 (기본은 일반 메시지, 상세는 서버 로그에만)
#API_DETAILED_ERRORS=1
# 동시에 실행할 수 있는 DB 연결 테스트 수(기본 5, 0 이면 제한 없음)
#CONNECTION_TEST_MAX=5

# Use mybatis mapper
USE_MYBATIS=1

# ORACLE_CLIENT_DIR
#ORACLE_CLIENT_DIR=
# ORACLE LIBRARY PATH
LD_LIBRARY_PATH=""

#MSSQL_IDLE_TIMEOUT_MS=30000
TUNNEL_KEEP_ALIVE_INTERVAL_MS=3600000
# LIMIT 없이 실행되는 쿼리의 최대 결과 행 수 (기본 100000, 0이면 제한 없음)
#MAX_RESULT_ROWS=100000
#USE_SQL_ENV=1
#USE_AWS_SECRET_MANAGER=1
#AWS_REGION=ap-northeast-2
#AWS_SECRET_KEY_ID=
#AWS_SECRET_ACCESS_KEY=
#REMOVE_KEYWORD_INJECTION_CHECK=1
# SQL 의 '__EN_이름__' 으로 읽을 수 있는 환경변수 허용 목록(쉼표 구분, 끝에 * 는 접두사). 없으면 에이전트 자신의 설정(AWS_*, SECRET_KEY, JWT_*, TLS_*, AGENT_DB_*)만 막는다.
#SQL_ENV_ALLOWLIST=MY_DB_*
# SQL 의 '__AS_비밀ID::키__' 로 읽을 수 있는 AWS 비밀 ID 허용 목록
#AWS_SECRET_ALLOWLIST=
# /api 파라미터 검사(따옴표 밖 값은 글자·숫자·_.,:+- 만 허용). 예전 동작이 필요하면 0
#API_PARAM_STRICT=0
# DB·IOT 조회 응답의 비밀번호 마스킹을 끄고 예전처럼 평문으로 받으려면 1
#EXPOSE_DB_SECRETS=1
~~~

### create JWT key

~~~bash
mkdir jwt
ssh-keygen -t rsa -b 4096 -m PEM -f ./jwt/jwtRS256.key
# empty passphrase - just press enter
openssl rsa -in ./jwt/jwtRS256.key -pubout -outform PEM -out ./jwt/jwtRS256.key.pub
~~~

### create SSL key

~~~bash
mkdir cert
openssl genrsa -out ./cert/privkey.pem 2048
openssl req -new -sha256 -key ./cert/privkey.pem -out ./cert/csr.pem
openssl x509 -req -in ./cert/csr.pem -signkey ./cert/privkey.pem -out ./cert/cert.pem
~~~

### install nodejs

[nodejs](https://nodejs.org/en)

### install unixODBC

* unixODBC binaries and development libraries for module compilation
  * on Ubuntu/Debian `sudo apt-get install unixodbc unixodbc-dev`
  * on RedHat/CentOS `sudo yum install unixODBC unixODBC-devel`
  * on OSX
    * using macports.org `sudo port unixODBC`
    * using brew `brew install unixODBC`
  * on FreeBSD from ports `cd /usr/ports/databases/unixODBC; make install`
  * on IBM i `yum install unixODBC unixODBC-devel` (requires [yum](http://ibm.biz/ibmi-rpms))
* ODBC drivers for target database
* properly configured odbc.ini and odbcinst.ini.
* print config info `odbcinst -j`
* test dsn `isql -v mydsn myusername mypassword`

### Oracle Client mode

#### Thin mode (nodejs default)

* Support Oracle Database version 12.1 or later

#### Thick mode (docker-compose default)

* Support Oracle Database version 21, 19, 18, 12, and 11.2

* If you are using Docker, it runs by default in thick mode, so you don't need to install client.

#### Thick mode install

* download client

* <https://www.oracle.com/database/technologies/instant-client/downloads.html>
* unzip client
* uncomment ORACLE_CLIENT_DIR with your client path
* more detail in <https://node-oracledb.readthedocs.io/en/latest/user_guide/installation.html#install-oracle-client-to-use-thick-mode>

## run

~~~bash
# install packages
npm install

# production mode
npm run deploy:prod

# dev mode
npm run dev
~~~

## log

### pm2 log

~~~bash
# install logrotate
npx pm2 install pm2-logrotate
npx pm2 set pm2-logrotate:max_size 100M
npx pm2 set pm2-logrotate:compress true
npx pm2 set pm2-logrotate:retain 31

# Generate Startup Script
npx pm2 startup

# Freeze your process list across server restart
npx pm2 save

# pm2 log
npx pm2 log
~~~

### file log

~~~bash
tail -f ./logs/debug/${DATE}.log
tail -f ./logs/error/${DATE}.log
~~~

## stop

~~~bash
npx pm2 stop 0
~~~

## connection test

~~~bash
# You have to use -k option for avoid self signed certificate problem.
# You can replace your certificate files from CA.
curl https://localhost:7890/ -k -H 'authorization: <token from jwt/token.txt>'
~~~

Response

~~~json
{"status":"ok","result":"Authentication complete."}
~~~

## Run docker

컨테이너는 root 로 시작하지만, 마운트한 키·인증서 파일을 `node` 사용자(uid 1000)가 읽을 수 있고 로그·토큰·DB 경로에 쓸 수 있으면 자동으로 `node` 사용자로 낮춰 실행한다.
접근할 수 없으면 예전처럼 root 로 실행하고 경고를 출력한다(`chown -R 1000:1000 jwt cert logs` 로 소유자를 바꾸면 비root 로 실행된다). 항상 root 로 실행하려면 `RUN_AS_ROOT=1`.

<https://hub.docker.com/r/sclabio/sclab-agent>
