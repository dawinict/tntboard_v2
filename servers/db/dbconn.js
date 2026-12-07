import mariadb from 'mariadb';
import dbinfo from './dbinfo.js';
import { createSqlLoggingProxy } from './sqlLogging.js';
const config = dbinfo.local;

const pool = mariadb.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      connectionLimit: 3,
      dateStrings: true,
      bigIntAsNumber: true,
      insertIdAsNumber: true,
      decimalAsNumber: true,
      multipleStatements: true,
      validationQuery: 'select 1',
      testWhileIdle: true

});

// 공통 연결 풀을 래핑해 각 모델의 query, batch 및 획득한 연결의 SQL을 공통 로거로 전달합니다.
export default createSqlLoggingProxy(pool);