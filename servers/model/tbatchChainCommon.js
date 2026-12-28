// =============================================================
// tbatchChainCommon.js — 배치체인 / 배치체인 파일흐름 조회의 공통 부분
//
// 사용처: tbatchChain.js (배치체인), tbatchChainFlow.js (배치체인 파일흐름)
// 조회 조건을 추가하거나 바꿀 때는 이 파일의 buildWhere 만 고치면 두 화면에 함께 적용됩니다.
//
// 왜 JOIN 을 안 쓰나: batch_chain_step 과 rsync_terastream_logs 는 사무실 DB 에서
// 정렬 규칙(collation)이 달라 JOIN 이 실패할 수 있습니다. 그래서 따로 조회한 뒤 합칩니다.
// =============================================================
import mondb from '../db/dbconn.js';

/** 스크립트의 입력·출력 파일을 나타내는 rsync_terastream_deps.ref_type 값 */
export const FILE_TYPES = ['in_file', 'out_file'];

const JOBS_PER_QUERY = 500;   // IN (...) 한 번에 넘기는 스크립트 수

// 정렬 키 → 실제 SQL 컬럼. 화면에서 받은 값을 SQL 에 그대로 넣지 않으려고 반드시 이 표를 거칩니다.
const SORT_COLUMNS = {
    chain: 'chain_id',
    cnt: 'step_cnt',
    upd: 'last_upd_dt',
};

// "이 스크립트가 들어 있는 체인"을 찾는 SQL. 뒤에 LIKE ? 또는 IN (?) 를 붙여 사용
const CHAINS_WITH_JOB = 'SELECT chain_id FROM batch_chain_step WHERE job_id';

/** 스크립트명 비교용 이름 (DB 가 대소문자를 구분하지 않으므로 소문자로 맞춤) */
export function toJobKey(jobId) {
    return String(jobId).toLowerCase();
}

/** 스크립트명 목록 → 중복을 빼고 500개씩 나눈 목록 (IN 조건이 너무 길어지지 않게) */
export function splitJobIds(jobIds) {
    const uniqueIds = [...new Set(jobIds)];
    const groups = [];
    for (let start = 0; start < uniqueIds.length; start += JOBS_PER_QUERY) {
        groups.push(uniqueIds.slice(start, start + JOBS_PER_QUERY));
    }
    return groups;
}

// LIKE 검색어에 든 \ % _ 를 특수문자가 아니라 글자 그대로 찾도록 바꿈
export function likeContains(text) {
    return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

// 업무코드 → 그 업무의 수집된 스크립트명 목록
async function findJobIdsByBiz(bizCd) {
    const rows = await mondb.query('SELECT DISTINCT file_name FROM rsync_terastream_logs WHERE biz_se_cd = ?', [bizCd]);
    return rows.map((row) => row.file_name);
}

const MASTER_SEARCH_COLUMNS = {
    department: ['COALESCE(BIZ.option_value1, M.div_cd)', 'DEPT.code_nm'],
    bizCode: ['M.biz_se_cd', 'BIZ.code_nm'],
    jobName: ['M.JOB_ID', 'M.JOB_NAME'],
};

async function findJobIdsByMasterField(field, keyword) {
    const columns = MASTER_SEARCH_COLUMNS[field];
    if (!columns) throw new Error(`Unknown batch-job search field: ${field}`);
    const rows = await mondb.query(
        `SELECT DISTINCT M.JOB_ID AS jobId
           FROM batch_job_mst M
           LEFT JOIN com_code BIZ
             ON BIZ.parent_cd = 'bizDiv'
            AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = M.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
            AND BIZ.del_yn = 'N'
           LEFT JOIN com_code DEPT
             ON DEPT.parent_cd = 'divCd'
            AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = COALESCE(BIZ.option_value1, M.div_cd) COLLATE utf8mb4_uca1400_ai_ci
            AND DEPT.del_yn = 'N'
          WHERE (${columns.map((column) => `${column} LIKE ?`).join(' OR ')})`,
        columns.map(() => likeContains(keyword)),
    );
    const jobIds = rows.map((row) => row.jobId);
    if (field === 'department') {
        const sourceRows = await mondb.query(
            `SELECT DISTINCT L.file_name AS jobId
               FROM rsync_terastream_logs L
               LEFT JOIN com_code BIZ
                 ON BIZ.parent_cd = 'bizDiv'
                AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = L.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
                AND BIZ.del_yn = 'N'
               LEFT JOIN com_code DEPT
                 ON DEPT.parent_cd = 'divCd'
                AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = BIZ.option_value1 COLLATE utf8mb4_uca1400_ai_ci
                AND DEPT.del_yn = 'N'
              WHERE (BIZ.option_value1 LIKE ? OR DEPT.code_nm LIKE ?)`,
            [likeContains(keyword), likeContains(keyword)],
        );
        jobIds.push(...sourceRows.map((row) => row.jobId));
    }
    if (field === 'bizCode') {
        const sourceRows = await mondb.query(
            `SELECT DISTINCT L.file_name AS jobId
               FROM rsync_terastream_logs L
               LEFT JOIN com_code BIZ
                 ON BIZ.parent_cd = 'bizDiv'
                AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = L.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
                AND BIZ.del_yn = 'N'
              WHERE (L.biz_se_cd LIKE ? OR BIZ.code_nm LIKE ?)`,
            [likeContains(keyword), likeContains(keyword)],
        );
        jobIds.push(...sourceRows.map((row) => row.jobId));
    }
    if (field === 'jobName') {
        const sourceRows = await mondb.query(
            'SELECT DISTINCT file_name FROM rsync_terastream_logs WHERE file_name LIKE ?',
            [likeContains(keyword)],
        );
        jobIds.push(...sourceRows.map((row) => row.file_name));
    }
    return [...new Set(jobIds)];
}

async function findJobIdsByFileType(refType, keyword) {
    const rows = await mondb.query(
        `SELECT DISTINCT L.file_name
           FROM rsync_terastream_deps D
           JOIN rsync_terastream_logs L ON L.id = D.log_id
          WHERE D.ref_type = ?
            AND (D.ref_target LIKE ? OR SUBSTRING_INDEX(D.ref_target, '/', -1) LIKE ?)`,
        [refType, likeContains(keyword), likeContains(keyword)],
    );
    return rows.map((row) => row.file_name);
}

// 입력·출력 파일명에 검색어가 들어 있는 스크립트명 목록. 폴더 이름은 빼고 맨 뒤 파일 이름만 비교
async function findJobIdsByFile(keyword) {
    const rows = await mondb.query(
        `SELECT DISTINCT L.file_name
           FROM rsync_terastream_deps D
           JOIN rsync_terastream_logs L ON L.id = D.log_id
          WHERE D.ref_type IN (?)
            AND SUBSTRING_INDEX(D.ref_target, '/', -1) LIKE ?`,
        [FILE_TYPES, likeContains(keyword)],
    );
    return rows.map((row) => row.file_name);
}

// 검색어 조건: 체인ID, 스크립트명, (파일흐름 화면이면) 입력·출력 파일명 중 하나에 들어 있는 체인
async function buildKeywordCondition(keyword, searchFiles) {
    const like = likeContains(keyword);
    const parts = ['chain_id LIKE ?', `chain_id IN (${CHAINS_WITH_JOB} LIKE ?)`];
    const params = [like, like];
    const fileJobIds = searchFiles ? await findJobIdsByFile(keyword) : [];
    if (fileJobIds.length) {
        parts.push(`chain_id IN (${CHAINS_WITH_JOB} IN (?))`);
        params.push(fileJobIds);
    }
    return { sql: `(${parts.join(' OR ')})`, params };
}

/**
 * 조회 조건 → WHERE 절. 비어 있는 조건은 넣지 않음
 * searchFiles: true 면 검색어로 입력·출력 파일명도 찾음 (파일흐름 화면)
 * @returns {Promise<{ sql: string, params: any[] } | null>} null 이면 맞는 체인이 없음 (업무코드에 수집된 스크립트가 없을 때)
 */
export async function buildWhere({ keyword, chainId, jobId, bizCd, useYn, inOutFilters, searchFiles = false }) {
    const conditions = [];
    const params = [];
    function add(sql, ...values) {
        conditions.push(sql);
        params.push(...values);
    }

    if (useYn) add('use_yn = ?', useYn);
    if (keyword) {
        const condition = await buildKeywordCondition(keyword, searchFiles);
        add(condition.sql, ...condition.params);
    }
    if (chainId) add('chain_id LIKE ?', likeContains(chainId));
    if (jobId) add(`chain_id IN (${CHAINS_WITH_JOB} LIKE ?)`, likeContains(jobId));
    if (bizCd) {
        const bizJobIds = await findJobIdsByBiz(bizCd);
        if (!bizJobIds.length) return null;
        add(`chain_id IN (${CHAINS_WITH_JOB} IN (?))`, bizJobIds);
    }
    if (inOutFilters) {
        // 소스명은 참조 파일을 해석한 뒤 결과 쌍 단위로 필터링합니다.
        const fields = [
            ['department', inOutFilters.department],
            ['bizCode', inOutFilters.bizCode],
            ['jobName', inOutFilters.jobName],
        ];
        for (const [field, value] of fields) {
            if (!value) continue;
            const jobIds = await findJobIdsByMasterField(field, value);
            if (!jobIds.length) return null;
            const useCondition = useYn ? ' AND use_yn = ?' : '';
            add(`chain_id IN (${CHAINS_WITH_JOB} IN (?)${useCondition})`, jobIds, ...(useYn ? [useYn] : []));
        }
        for (const [refType, value] of [['in_file', inOutFilters.inFileName], ['out_file', inOutFilters.outFileName]]) {
            if (!value) continue;
            const jobIds = await findJobIdsByFileType(refType, value);
            if (!jobIds.length) return null;
            const useCondition = useYn ? ' AND use_yn = ?' : '';
            add(`chain_id IN (${CHAINS_WITH_JOB} IN (?)${useCondition})`, jobIds, ...(useYn ? [useYn] : []));
        }
    }
    return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

/** 조건에 맞는 전체 체인 수 / 스텝 수 (화면 상단 "체인 N개 · 스텝 N개"와 페이지 이동에 사용) */
export async function countChains(where) {
    const [counts] = await mondb.query(
        `SELECT COUNT(DISTINCT chain_id) AS total, COUNT(*) AS total_steps FROM batch_chain_step ${where.sql}`,
        where.params,
    );
    return { total: Number(counts?.total ?? 0), totalSteps: Number(counts?.total_steps ?? 0) };
}

/** 정렬한 체인 목록 중 현재 페이지. 값이 같을 때는 체인ID 순으로 고정해 페이지마다 순서가 흔들리지 않게 함 */
export async function findChains(where, { sort, dir, page, size }) {
    const orderColumn = SORT_COLUMNS[sort] ?? SORT_COLUMNS.chain;
    const orderDirection = dir === 'asc' ? 'ASC' : 'DESC';
    return mondb.query(
        `SELECT chain_id,
                COUNT(*)    AS step_cnt,
                MAX(upd_dt) AS last_upd_dt
           FROM batch_chain_step ${where.sql}
          GROUP BY chain_id
          ORDER BY ${orderColumn} ${orderDirection}, chain_id ASC
          LIMIT ? OFFSET ?`,
        [...where.params, size, (page - 1) * size],
    );
}
