import { Request } from 'express';
import { App } from '../../app';
import { USE_MYBATIS } from '../../config';
import { DBManager } from '../../db/DBManager';
import type { SCLABResponseData } from '../../types';
import {
  hasSql,
  replaceString,
  getPlaceHolders,
  safeReplaceString,
  assertSafeMybatisParams,
  isStrictParams,
  UnsafeParamError,
} from '../../util/util';
import { CommonHandler } from '../CommonHandler';
import MybatisMapper from 'mybatis-mapper';

export class APIHandler extends CommonHandler {
  static async handle(req: Request): Promise<SCLABResponseData> {
    try {
      const path = req.path;
      const api = await App.agentConfig.getAPI(path);
      const valueObj: any = {};

      const placeHolders = getPlaceHolders(api.SQL);
      for (const key of placeHolders) {
        valueObj[key] = '';
      }

      const paramKeys = Object.keys(req.query);
      const keys: string[] = [];
      for (const key of paramKeys) {
        keys.push(key);
      }
      if (keys.length > 0) {
        let paramKey: string, reqData: any;
        for (let i = 0, len = keys.length; i < len; i++) {
          paramKey = keys[i];
          reqData = req.query[paramKey];

          if (reqData && api.injectionCheck) {
            if (hasSql(typeof reqData === 'string' ? reqData : JSON.stringify(reqData))) {
              return {
                status: 'error',
                result: `SQL injection detect with query param: ${paramKey}, ${reqData}`,
              };
            }
          }

          try {
            valueObj[paramKey] = JSON.parse(reqData);
          } catch (e) {
            valueObj[paramKey] = reqData;
          }
        }
      }

      let sql: string;
      // API_PARAM_STRICT=0 이면 예전처럼 검사 없이 치환한다(호환용).
      const strict = isStrictParams();
      // 문자열 안의 역슬래시를 이스케이프로 쓰는 DB(MySQL 계열, Snowflake, BigQuery, Databricks, ODBC)는 역슬래시를 거부한다.
      let backslashEscapes = true;
      try {
        backslashEscapes = ['mysql', 'odbc', 'snowflake', 'bigquery', 'databricks'].includes(DBManager.getClient(api.name).type);
      } catch (e) {
        // DB 를 못 찾으면 안전하게 거부 쪽으로 둔다.
      }
      if (USE_MYBATIS === '1') {
        if (strict) {
          assertSafeMybatisParams(api.SQL, valueObj, backslashEscapes);
        }
        sql = MybatisMapper.getStatement('api', path, valueObj);
      } else {
        sql = strict ? safeReplaceString(api.SQL, valueObj, backslashEscapes) : replaceString(api.SQL, valueObj);
      }

      const limit = /SELECT/i.test(sql) ? 10 : 0;
      const result = await DBManager.runSQL(api.name, sql, limit);

      if (req.headers && req.headers['total-count']) {
        const countResult = await DBManager.runSQL(api.name, `SELECT COUNT(*) AS count FROM (${DBManager.removeLimitClause(sql)})`, 1);
        return { status: 'ok', result, totalCount: countResult[0].count };
      }

      return { status: 'ok', result };
    } catch (e) {
      if (e instanceof UnsafeParamError) {
        return { status: 'error', result: e.message };
      }
      return { status: 'error', result: e };
    }
  }
}
