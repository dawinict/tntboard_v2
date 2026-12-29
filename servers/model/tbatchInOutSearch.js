// =============================================================
// tbatchInOutSearch.js — 배치IN/OUT파일흐름의 검색조건 → 읽어 볼 체인ID 목록
//
// 사용처: tbatchChainFlow.js 의 findInOutPage
// 순서: 조건마다 관련 스크립트명을 따로 조회 → 그 스크립트가 들어 있는 체인만 고름
// 여기서는 볼 필요가 없는 체인을 미리 빼기만 합니다. 정확한 비교는 tbatchChainFlow.js 의 pairMatches 가 합니다.
// 그래서 관련 스크립트가 너무 많으면 고르지 않고(null) 모든 체인을 후보로 둡니다.
// =============================================================
import mondb from '../db/dbconn.js';
import { likeContains, splitJobIds } from './tbatchChainCommon.js';

const MAX_JOB_NAMES = 20000;   // 조건 하나로 찾은 스크립트가 이보다 많으면 체인을 미리 고르지 않음
const CHAINS_PER_QUERY = 500;  // 체인ID 를 한 번에 조회하는 수
const CALL_TYPES = ['ts_call', 'c_call', 'sh_call', 'sql'];   // tbatchChainRelated.js 의 CALL_TYPES 와 같아야 함

// ---------- 부서 / 업무코드 ----------
const MASTER_COLUMNS = {
    department: ['COALESCE(BIZ.option_value1, M.div_cd)', 'DEPT.code_nm'],
    bizCode: ['M.biz_se_cd', 'BIZ.code_nm'],
};
const CODE_COLUMNS = {
    department: ['BIZ.option_value1', 'DEPT.code_nm'],
    bizCode: ['BIZ.code_id', 'BIZ.code_nm'],
};

const anyLike = (columns) => columns.map((column) => `${column} LIKE ?`).join(' OR ');

async function findMasterJobIds(field, keyword) {
    const columns = MASTER_COLUMNS[field];
    const rows = await mondb.query(
        `SELECT DISTINCT M.JOB_ID AS job_id
           FROM batch_job_mst M
           LEFT JOIN com_code BIZ
             ON BIZ.parent_cd = 'bizDiv'
            AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = M.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
            AND BIZ.del_yn = 'N'
           LEFT JOIN com_code DEPT
             ON DEPT.parent_cd = 'divCd'
            AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = COALESCE(BIZ.option_value1, M.div_cd) COLLATE utf8mb4_uca1400_ai_ci
            AND DEPT.del_yn = 'N'
          WHERE ${anyLike(columns)}`,
        columns.map(() => likeContains(keyword)),
    );
    return rows.map((row) => row.job_id);
}

// 공통코드에서 조건에 맞는 업무코드 (소문자)
async function findCommonBizCodes(field, keyword) {
    const columns = CODE_COLUMNS[field];
    const rows = await mondb.query(
        `SELECT BIZ.code_id
           FROM com_code BIZ
           LEFT JOIN com_code DEPT
             ON DEPT.parent_cd = 'divCd'
            AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = BIZ.option_value1 COLLATE utf8mb4_uca1400_ai_ci
            AND DEPT.del_yn = 'N'
          WHERE BIZ.parent_cd = 'bizDiv'
            AND BIZ.del_yn = 'N'
            AND (${anyLike(columns)})`,
        columns.map(() => likeContains(keyword)),
    );
    return new Set(rows.map((row) => row.code_id.toLowerCase()));
}

// 수집된 소스의 업무코드 중 조건에 맞는 것. 공통코드에 없는 업무코드도 글자로 찾을 수 있게 함
async function findSourceBizCodes(field, keyword) {
    const commonCodes = await findCommonBizCodes(field, keyword);
    const rows = await mondb.query('SELECT DISTINCT biz_se_cd FROM rsync_terastream_logs');
    const isTyped = (code) => field === 'bizCode' && code.includes(keyword.toLowerCase());
    return rows.map((row) => row.biz_se_cd).filter((code) => commonCodes.has(code.toLowerCase()) || isTyped(code.toLowerCase()));
}

async function findJobIdsByBusiness(field, keyword) {
    const masterJobIds = await findMasterJobIds(field, keyword);
    const bizCodes = await findSourceBizCodes(field, keyword);
    if (!bizCodes.length) return masterJobIds;
    const rows = await mondb.query(
        'SELECT DISTINCT file_name FROM rsync_terastream_logs WHERE biz_se_cd IN (?) LIMIT ?',
        [bizCodes, MAX_JOB_NAMES + 1],
    );
    return [...masterJobIds, ...rows.map((row) => row.file_name)];
}

// ---------- IN / OUT 파일명, 소스명 ----------
// 파일명 → 그 파일을 부르는 쪽이 deps.match_key 에 적었을 수 있는 이름들
//   sh, sql: 파일명 그대로 / C: 확장자를 뺀 이름 / TS: '_' 앞까지 자른 이름 (연결 규칙은 tbatchChainRelated.js 참고)
export function toCallKeys(fileName) {
    const keys = [fileName, fileName.replace(/\.[^.]*$/, '')];
    for (let position = fileName.indexOf('_'); position > 0; position = fileName.indexOf('_', position + 1)) {
        keys.push(fileName.slice(0, position));
    }
    return keys;
}

async function findCallerJobIds(fileNames) {
    const callerIds = [];
    for (const keys of splitJobIds(fileNames.flatMap(toCallKeys))) {
        const rows = await mondb.query(
            `SELECT DISTINCT L.file_name
               FROM rsync_terastream_deps D
               JOIN rsync_terastream_logs L ON L.id = D.log_id
              WHERE D.match_key IN (?)
                AND D.ref_type IN (?)
                AND L.file_ext = 'sh'`,
            [keys, CALL_TYPES],
        );
        callerIds.push(...rows.map((row) => row.file_name));
    }
    return callerIds;
}

// 참조 이름에 검색어가 들어 있는 소스 파일명 (쉘일 수도, 쉘이 부른 프로그램일 수도 있음)
async function findFileNamesByRef(refTypes, keyword) {
    const rows = await mondb.query(
        `SELECT DISTINCT L.file_name
           FROM rsync_terastream_deps D
           JOIN rsync_terastream_logs L ON L.id = D.log_id
          WHERE D.ref_type IN (?)
            AND D.ref_target LIKE ?
          LIMIT ?`,
        [refTypes, likeContains(keyword), MAX_JOB_NAMES + 1],
    );
    return rows.map((row) => row.file_name);
}

async function findJobIdsByFile(refType, keyword) {
    const fileNames = await findFileNamesByRef([refType], keyword);
    if (fileNames.length > MAX_JOB_NAMES) return fileNames;
    return [...fileNames, ...await findCallerJobIds(fileNames)];
}

async function findJobIdsBySource(keyword) {
    const jobIds = await findFileNamesByRef(CALL_TYPES, keyword);
    const sources = await mondb.query(
        'SELECT DISTINCT file_name FROM rsync_terastream_logs WHERE file_name LIKE ? LIMIT ?',
        [likeContains(keyword), MAX_JOB_NAMES + 1],
    );
    const sourceNames = sources.map((row) => row.file_name);
    if (sourceNames.length > MAX_JOB_NAMES) return sourceNames;
    return [...jobIds, ...await findCallerJobIds(sourceNames)];
}

// ---------- 스크립트명 → 체인 조건 ----------
// 스크립트가 너무 많으면 null (이 조건으로는 체인을 고르지 않음)
function toJobCondition(jobIds) {
    if (jobIds.length > MAX_JOB_NAMES) return null;
    // 찾은 스크립트가 없을 때 IN () 은 SQL 오류가 나므로, 아무것도 맞지 않는 null 을 넣음
    return { sql: 'job_id IN (?)', params: [jobIds.length ? jobIds : [null]] };
}

async function toJobNameCondition(keyword) {
    const rows = await mondb.query('SELECT DISTINCT JOB_ID AS job_id FROM batch_job_mst WHERE JOB_NAME LIKE ?', [likeContains(keyword)]);
    const jobIds = rows.length ? rows.map((row) => row.job_id) : [null];
    return { sql: '(job_id LIKE ? OR job_id IN (?))', params: [likeContains(keyword), jobIds] };
}

// 화면에서 값을 넣은 조건만 골라 조회. onlyUsed: 사용여부 조건도 함께 볼지
async function findJobConditions(filters) {
    const { department, bizCode, jobName, inFileName, outFileName, sourceName } = filters;
    const conditions = [];
    const add = (condition, onlyUsed) => { if (condition) conditions.push({ ...condition, onlyUsed }); };
    if (department) add(toJobCondition(await findJobIdsByBusiness('department', department)), true);
    if (bizCode) add(toJobCondition(await findJobIdsByBusiness('bizCode', bizCode)), true);
    if (jobName) add(await toJobNameCondition(jobName), true);
    if (inFileName) add(toJobCondition(await findJobIdsByFile('in_file', inFileName)), false);
    if (outFileName) add(toJobCondition(await findJobIdsByFile('out_file', outFileName)), false);
    if (sourceName) add(toJobCondition(await findJobIdsBySource(sourceName)), false);
    return conditions;
}

// 검색조건 → WHERE 절
async function buildChainWhere({ useYn, ...filters }) {
    const parts = useYn ? ['use_yn = ?'] : ['1 = 1'];
    const params = useYn ? [useYn] : [];
    for (const condition of await findJobConditions(filters)) {
        const useCondition = condition.onlyUsed && useYn ? ' AND use_yn = ?' : '';
        parts.push(`chain_id IN (SELECT chain_id FROM batch_chain_step WHERE ${condition.sql}${useCondition})`);
        params.push(...condition.params, ...(useCondition ? [useYn] : []));
    }
    return { sql: parts.join(' AND '), params };
}

/**
 * 조건에 맞을 수 있는 체인ID 를 체인ID 순서로 groupSize 개씩 돌려줌
 * 받는 쪽이 그만 받으면 뒤쪽 체인은 조회하지 않음 (for await 로 사용)
 */
export async function* readCandidateChainIds(filters, groupSize) {
    const where = await buildChainWhere(filters);
    let lastChainId = '';
    for (;;) {
        const rows = await mondb.query(
            `SELECT chain_id FROM batch_chain_step
              WHERE ${where.sql} AND chain_id > ?
              GROUP BY chain_id ORDER BY chain_id LIMIT ?`,
            [...where.params, lastChainId, CHAINS_PER_QUERY],
        );
        const chainIds = rows.map((row) => row.chain_id);
        for (let start = 0; start < chainIds.length; start += groupSize) yield chainIds.slice(start, start + groupSize);
        if (chainIds.length < CHAINS_PER_QUERY) return;
        lastChainId = chainIds.at(-1);
    }
}
