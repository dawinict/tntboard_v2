// =============================================================
// serviceLogRules.js — 서비스 요청 로그의 설정과 규칙
//   무엇을 남길지, 어떤 값을 가릴지, 성공인지 실패인지 정합니다.
//   쓰는 곳: ../middle/requestLog.js(기록), serviceLogFile.js(저장), tserviceLog.js(조회)
// =============================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSecret } from '../../src/lib/execScriptRules.js';

// ===== 설정 =====
export const LOG_FOLDER = process.env.SERVICE_LOG_DIR
    ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../logs/service');   // 로그 파일을 두는 폴더
export const KEEP_DAYS = 90;           // 보관 기간(일). 지난 파일은 자동으로 지움
export const WRITE_DELAY = 1000;       // 로그를 모았다가 파일에 쓰는 간격 (1000 = 1초)
export const MAX_WAITING = 10000;      // 파일에 쓰지 못할 때 메모리에 쌓아 둘 최대 건수
export const SLOW_MS = 500;            // 이 시간을 넘으면 '느린 요청' (500 = 0.5초)
export const PAGE_SIZE = 50;           // 한 페이지에 보여주는 건수
export const SEARCH_TIME = 400;        // 조회에 쓰는 시간. 넘으면 그때까지 찾은 것만 세고 '이상'으로 표시
const HIDDEN = '***';                  // 비밀번호 같은 값 대신 남길 글자
const MAX_VALUE = 200;                 // 요청 값 1개의 최대 길이
const MAX_PARAMS = 1000;               // 요청 값 전체의 최대 길이
const MAX_REASON = 300;                // 실패 이유의 최대 길이

/** 결과 코드. 화면에 보이는 이름은 src/lib/components/serviceLog.ts 에 있음 */
export const RESULT = { OK: 'OK', FAIL: 'FAIL', CANCEL: 'CANCEL', DOWN: 'DOWN' };

// 주소의 첫 칸 → 서비스 이름. servers/server.js 에 주소를 추가하면 여기에도 추가 (없으면 주소가 그대로 보임)
const SERVICE_NAMES = {
    logonchk: '로그인', dashboard: '홈', performcomposit: '성능', performdetail: '성능 상세',
    testcomposit: '테스트', testdetail: '테스트 상세', transformboard: '이행', transformscenario: '이행 시나리오',
    loaddataverifyresult: '데이터', useruploadmanagement: '사용자 관리', datamanagement: 'Data 검증 관리',
    performmanagement: '성능 Data 관리', scenariouploadmanagement: '시나리오 관리', dataverification: '데이터검증',
    dependencytrace: '소스분석', comcode: '공통 코드', trnshistory: '이관 이력', parserules: '코드 분석룰',
    batchjobs: '배치작업', batchchain: '배치체인', envcode: '환경변수 코드', execscript: '스크립트 실행',
    servicelog: '서비스 로그', fileverify: '파일검증',
};

export function serviceName(address) {
    const first = address.split('/')[1] ?? '';
    return SERVICE_NAMES[first.toLowerCase()] ?? `/${first}`;
}

/** 2026-12-29 14:05:09.123 모양 (서버 PC 의 시간) */
export function timeText(date) {
    const two = (number) => String(number).padStart(2, '0');
    const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    const time = `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
    return `${day} ${time}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

/** 글 속에 'password=값' 처럼 적힌 비밀번호를 가림 */
export function hideSecretText(text) {
    return text.replace(/((?:pass\w*|pwd|secret|token|api_?key)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;]+)/gi, `$1${HIDDEN}`);
}

function safeValue(name, value) {
    if (isSecret(name)) return HIDDEN;
    const text = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
    return hideSecretText(text).slice(0, MAX_VALUE);
}

/** 주소 뒤 조회조건은 값까지, 저장 내용(body)은 비밀번호가 섞일 수 있어 항목 이름만 남김 */
export function safeParams(query, body) {
    const parts = Object.entries(query ?? {}).map(([name, value]) => `${name}=${safeValue(name, value)}`);
    const isPlainBody = body && typeof body === 'object' && !Buffer.isBuffer(body);
    const names = isPlainBody ? Object.keys(body) : [];
    if (names.length) parts.push(`[보낸 항목] ${names.slice(0, 50).join(', ')}`);
    return parts.join('  ').slice(0, MAX_PARAMS);
}

/** DB 오류 글에는 실행한 SQL 과 값이, JSON 오류 글에는 보낸 내용이 붙어 나옴. 비밀번호가 섞일 수 있어 그 부분은 뺌 */
export function safeReason(message) {
    if (/\bJSON\b/.test(message)) return '보낸 내용이 올바른 JSON 이 아님';
    const text = String(message ?? '').split(/\s*(?:\bsql:|- parameters:)/i)[0];
    return hideSecretText(text).trim().slice(0, MAX_REASON);
}

/** 로그인은 비밀번호가 틀려도 200 으로 답하므로 내용으로 판단 */
function loginReason(answer) {
    if (Number(answer?.hg) === 0) return '허가되지 않은 IP';
    return Number(answer?.chk) === 1 ? '' : '비밀번호가 맞지 않음';
}

/** 서버의 답(JSON)을 보고 실패 이유를 돌려줌. 성공이면 빈 글자 */
export function failReason(address, status, answer) {
    if (status >= 400) return safeReason(answer?.message) || `상태 코드 ${status}`;
    if (/^\/logonchk\/?$/i.test(address)) return loginReason(answer);
    const isRefused = answer?.err === 1 || answer?.rdata === 0;   // 200 으로 답하지만 처리하지 못한 경우
    return isRefused ? safeReason(answer.message) || '처리하지 못함' : '';
}
