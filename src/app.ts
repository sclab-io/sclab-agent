import { logger, stream } from './util/logger';
import figlet from 'figlet';
import {
  AGENT_DB_PATH,
  JWT_PRIVATE_KEY_PATH,
  JWT_EXPIRES_IN,
  JWT_TOKEN_PATH,
  LOG_TOKEN,
  LD_LIBRARY_PATH,
  LOG_DIR,
  NODE_ENV,
  ORACLE_CLIENT_DIR,
  PORT,
  SECRET_KEY,
  TLS_CERT,
  TLS_KEY,
  USE_MYBATIS,
} from './config';
import jwt from 'jsonwebtoken';
import type { API, SCLABResponseData } from './types';
import { AgentConfig } from './db/AgentConfig';
import { DBManager } from './db/DBManager';
import { APIHandler } from './api/endpoint/APIHandler';
import { ManageHandler } from './api/manage/ManageHandler';
import MybatisMapper from 'mybatis-mapper';
import { IOTManager } from './iot/IOTManager';
import oracledb from 'oracledb';
import express, { Request, Response } from 'express';
import https from 'https';
import fs from 'fs';
import path from 'path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import hpp from 'hpp';
import morgan from 'morgan';
import { jwtMiddleware } from './middlewares/jwt.middleware';
import helmet from 'helmet';
import errorMiddleware from './middlewares/error.middleware';

export class App {
  public port: number | string;
  public jwtPubKey?: Buffer;
  public app: express.Application;
  public static agentConfig: AgentConfig;

  public static registerAPI(api: API, namespace: string = 'api') {
    // XML 속성값(namespace, id)에 들어가는 값은 속성을 벗어나지 못하도록 이스케이프한다. SQL 본문은 <if> 등 태그를 쓰므로 그대로 둔다.
    const attr = (v: string) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const mapper = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN" "http://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="${attr(namespace)}">
  <select id="${attr(api.path)}">
      ${api.SQL}
  </select>
</mapper>
      `;
    MybatisMapper.createMapper([mapper]);
  }

  constructor() {
    this.app = express();
    this.port = PORT || 7890;
    logger.info('\n' + figlet.textSync('SCLAB AGENT', { font: 'Star Wars' }));
    logger.info(`======================================================================================`);
    logger.info(`NODE_ENV: ${NODE_ENV}`);
    logger.info(`LOG_DIR: ${LOG_DIR}`);
    logger.info(`🚀 App listening on the port ${this.port}`);
    this.generateJWTKey();
    this.initializeMiddlewares();
  }

  public async init() {
    this.app.all('/*', async (req: Request, res: Response) => {
      const ip = String(req.headers['x-forwarded-for'] || req.ip)
        .replace(/[^\x20-\x7e]/g, '?')
        .slice(0, 200);
      logger.info(`path: ${req.path.replace(/[^\x20-\x7e]/g, '?')}, ip: ${ip}`);

      let data: SCLABResponseData;

      try {
        if (req.path.startsWith('/api')) {
          data = await APIHandler.handle(req);
        } else if (req.path.startsWith('/manage')) {
          data = await ManageHandler.handle(req);
        } else if (req.path === '/') {
          data = {
            status: 'ok',
            result: 'Authentication complete.',
          };
        }

        if (data.status === 'error' && req.path.startsWith('/api') && process.env.API_DETAILED_ERRORS !== '1') {
          // /api 호출자에게는 DB 오류 상세(SQL, 호스트, 계정 등)를 돌려주지 않고 서버 로그에만 남긴다. 예전 동작은 API_DETAILED_ERRORS=1.
          logger.error(`API error ${req.path}: ${JSON.stringify(data.result)}`);
          data.result = { message: typeof data.result === 'string' ? data.result : 'Query failed. See agent log for details.' };
        } else if (data.status === 'error') {
          if (typeof data.result === 'object') {
            const error = JSON.stringify(data.result);
            const errData = JSON.parse(error);
            errData.message = data.result.message;
            data.result = errData;
          }
        }
        this.response(res, data);
      } catch (e) {
        this.error(res, e);
      }
    });

    this.listen();

    try {
      await this.initDB();
    } catch (e) {
      logger.error(e);
    }

    try {
      await this.initAPI();
    } catch (e) {
      logger.error(e);
    }

    try {
      await this.initIOT();
    } catch (e) {
      logger.error(e);
    }
  }

  public async initDB(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (ORACLE_CLIENT_DIR) {
        logger.info('ORACLE_CLIENT_DIR : ' + ORACLE_CLIENT_DIR);
        try {
          oracledb.initOracleClient({
            libDir: ORACLE_CLIENT_DIR,
          });
        } catch (e) {
          logger.error(e);
        }
      } else if (LD_LIBRARY_PATH) {
        logger.info('LD_LIBRARY_PATH : ' + LD_LIBRARY_PATH);
        try {
          oracledb.initOracleClient();
        } catch (e) {
          logger.error(e);
        }
      }

      App.agentConfig = new AgentConfig(AGENT_DB_PATH, async () => {
        const dbList = await App.agentConfig.getDBList();
        for (let i = 0, len = dbList.length; i < len; i++) {
          try {
            await DBManager.addDB(dbList[i]);
          } catch (e) {
            logger.error(e);
            reject(e);
          }
        }

        resolve();
      });
    });
  }

  public async initIOT() {
    const iotList = await App.agentConfig.getAllIOT();
    for (let i = 0, len = iotList.length; i < len; i++) {
      try {
        await IOTManager.add(iotList[i]);
      } catch (e) {
        logger.error(e);
      }
    }
  }

  public async initAPI() {
    logger.debug(`initAPI called. USE_MYBATIS: ${USE_MYBATIS}`);
    if (USE_MYBATIS !== '1') {
      logger.debug('USE_MYBATIS is not 1, skipping initAPI');
      return;
    }
    const apiList = await App.agentConfig.getAPIListAll();
    logger.debug(`Found ${apiList.length} APIs to register.`);
    for (let i = 0, len = apiList.length; i < len; i++) {
      try {
        logger.debug(`Registering API: ${apiList[i].path}`);
        App.registerAPI(apiList[i]);
      } catch (e) {
        logger.error(e);
      }
    }
  }

  public generateJWTKey() {
    // 인증 미들웨어는 키 읽기 성공 여부와 관계없이 항상 등록한다(fail-closed). 키가 없으면 모든 요청이 거부된다.
    this.app.use(jwtMiddleware);
    if (!SECRET_KEY) {
      logger.warn('SECRET_KEY is not set. Setting SECRET_KEY is strongly recommended.');
    }
    try {
      const privateKey = fs.readFileSync(JWT_PRIVATE_KEY_PATH!);
      // 기존 토큰(만료·scope 없음)은 계속 유효하다. JWT_EXPIRES_IN(예: 30d)을 주면 새로 발급하는 토큰에만 만료가 붙는다.
      const signOptions: jwt.SignOptions = { algorithm: 'RS256' };
      if (JWT_EXPIRES_IN) {
        signOptions.expiresIn = JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'];
      }
      const adminToken = jwt.sign({ id: SECRET_KEY }, privateKey, signOptions);
      // 데이터 조회(/api/*)만 가능한 토큰
      const apiToken = jwt.sign({ id: SECRET_KEY, scope: 'api' }, privateKey, signOptions);

      // 토큰은 로그에 남기지 않고 파일(권한 600)로 저장한다. 이전 방식(로그 출력)이 필요하면 LOG_TOKEN=1.
      const tokenPath = JWT_TOKEN_PATH || path.join(path.dirname(JWT_PRIVATE_KEY_PATH!), 'token.txt');
      try {
        fs.writeFileSync(tokenPath, adminToken + '\n', { mode: 0o600 });
        fs.chmodSync(tokenPath, 0o600);
        const apiTokenPath = tokenPath.replace(/(\.[^./\\]*)?$/, m => `-api${m}`);
        fs.writeFileSync(apiTokenPath, apiToken + '\n', { mode: 0o600 });
        fs.chmodSync(apiTokenPath, 0o600);
        logger.info(`Authorization token files written: ${tokenPath}, ${apiTokenPath}`);
      } catch (e) {
        logger.warn(`Could not write token file (${tokenPath}). Set JWT_TOKEN_PATH or LOG_TOKEN=1.`);
      }
      if (LOG_TOKEN === '1') {
        logger.info('Add authorization to Headers');
        logger.info(`authorization: ${adminToken}`);
      }
    } catch (e) {
      logger.error('JWT private key could not be loaded. All requests will be rejected until the key is configured.');
      logger.error(e);
    }
  }

  private initializeMiddlewares() {
    // 접근 로그에는 쿼리스트링 값(조회 조건·개인정보 가능)을 남기지 않는다. LOG_QUERY=1 이면 예전처럼 전체 URL 을 남긴다.
    morgan.token('safe-url', (req: Request) => {
      const url = req.originalUrl || req.url;
      return process.env.LOG_QUERY === '1' ? url : url.split('?')[0];
    });
    this.app.use(
      morgan(
        ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"',
        { stream },
      ),
    );
    this.app.use(hpp());
    this.app.use(helmet());
    this.app.use(compression());
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(cookieParser());
    this.app.use(errorMiddleware);
  }

  public listen() {
    https
      .createServer(
        {
          key: fs.readFileSync(TLS_KEY!),
          cert: fs.readFileSync(TLS_CERT!),
          minVersion: 'TLSv1.2',
        },
        this.app,
      )
      // LISTEN_HOST(예: 127.0.0.1)를 주면 해당 주소에서만 접속을 받는다. 기본은 모든 인터페이스(예전과 동일).
      .listen(this.port as number, process.env.LISTEN_HOST || undefined);
  }

  public error(res: Response, err: any, status: number = 401) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
    });
    res.end(JSON.stringify({ error: err instanceof Error ? { message: err.message } : err }));
  }

  public response(res: Response, data: SCLABResponseData, status: number = 200) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
    });
    res.end(JSON.stringify(data));
  }
}
