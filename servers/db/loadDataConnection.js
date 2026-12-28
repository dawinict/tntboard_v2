// =============================================================
// loadDataConnection.js — LOAD DATA(파일 한 번에 넣기) 전용 DB 연결
//   DB 가 다른 PC 에 있어서 파일 내용을 이 서버가 보내 주는 LOCAL 방식이 필요합니다.
//   보통 조회에는 필요 없는 기능이라 공용 연결(dbconn.js)에는 켜지 않고, 여기서만 켭니다.
//   다 쓰면 반드시 connection.end() 로 닫아야 합니다.
// =============================================================
import mariadb from 'mariadb';
import dbinfo from './dbinfo.js';

const CONNECT_TIMEOUT_MS = 10000;   // 기본값 1초는 다른 PC 의 DB 에 붙을 때 가끔 모자람

export function openLoadDataConnection() {
    return mariadb.createConnection({ ...dbinfo.local, permitLocalInfile: true, connectTimeout: CONNECT_TIMEOUT_MS, bigIntAsNumber: true });
}
