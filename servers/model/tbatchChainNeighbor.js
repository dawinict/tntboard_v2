// =============================================================
// tbatchChainNeighbor.js — 배치 작업 목록과, 작업 1개의 선행 / 후행 작업 조회
//
// 화면: 배치 선후행 (src/lib/BatchChainNeighbor.svelte)
// 테이블: batch_job_flow — 배치분석 엑셀의 한 줄이 한 행 (만드는 SQL: servers/db/테이블수정사항_20261225.dat 의 5번 구역)
//   job_id = 작업명(예: mtaaac04.sh). batch_chain_step.job_id 와 같은 모양입니다.
//   prev_jobs(선행작업명), next_jobs(후행작업명) 에는 작업명이 쉼표로 이어져 있습니다.
// 선행 = 그 작업의 prev_jobs + 그 작업을 next_jobs 에 적은 작업 (후행은 반대).
//   한쪽 행에만 적힌 연결이 있어서 양쪽을 모두 봅니다. 엑셀에 자기 행이 없는 작업도 그래서 앞뒤가 나옵니다.
// =============================================================
import mondb from '../db/dbconn.js';
import { likeContains, toJobKey } from './tbatchChainCommon.js';

const MAX_JOBS = 300;   // 목록에 보여줄 최대 작업 수

// ---------- 작업 목록 ----------
// 부서에 속한 업무코드. 엑셀에는 부서가 없어서 공통코드의 연결(업무코드 bizDiv 의 option_value1 = 부서코드)을 씀
async function findAppCdsByDept(deptCd) {
    const rows = await mondb.query(
        "SELECT code_id FROM com_code WHERE parent_cd = 'bizDiv' AND option_value1 = ? AND use_yn = 'Y'",
        [deptCd],
    );
    // 업무코드가 없는 부서면 IN () 이 되어 SQL 오류가 나므로, 아무것도 찾지 않는 null 을 넣음
    return rows.length ? rows.map((row) => row.code_id) : [null];
}

// 더 있는지 알려고 1개 더 조회
async function findJobRows({ keyword, jobDesc, appCd, deptCd }) {
    const conditions = ['1 = 1'];
    const params = [];
    if (keyword) {
        conditions.push('job_id LIKE ?');
        params.push(likeContains(keyword));
    }
    if (jobDesc) {
        conditions.push('job_desc LIKE ?');
        params.push(likeContains(jobDesc));
    }
    if (appCd) {
        conditions.push('app_cd = ?');
        params.push(appCd);
    }
    if (deptCd) {
        conditions.push('app_cd IN (?)');
        params.push(await findAppCdsByDept(deptCd));
    }
    return mondb.query(
        `SELECT job_id, app_cd, job_desc
           FROM batch_job_flow
          WHERE ${conditions.join(' AND ')}
          ORDER BY job_id
          LIMIT ?`,
        [...params, MAX_JOBS + 1],
    );
}

// ---------- 선행 / 후행 ----------
async function findOwnRows(jobNames) {
    return mondb.query('SELECT * FROM batch_job_flow WHERE job_id IN (?)', [jobNames]);
}

// 다른 작업의 행 중에서 이 작업을 선행이나 후행으로 적은 행
async function findMentionRows(jobName) {
    return mondb.query(
        `SELECT job_id,
                FIND_IN_SET(?, next_jobs) > 0 AS is_prev,
                FIND_IN_SET(?, prev_jobs) > 0 AS is_next
           FROM batch_job_flow
          WHERE FIND_IN_SET(?, next_jobs) OR FIND_IN_SET(?, prev_jobs)`,
        [jobName, jobName, jobName, jobName],
    );
}

// 'a.sh,b.sh,' → ['a.sh', 'b.sh'] (엑셀에 쉼표로 끝나는 칸이 있어 빈 값은 뺌)
function splitJobNames(text) {
    return (text ?? '').split(',').map((name) => name.trim()).filter(Boolean);
}

// 같은 작업은 한 번만 남김. 대소문자는 구분하지 않음
function uniqueJobNames(jobNames) {
    const namesByKey = new Map();
    for (const jobName of jobNames) {
        if (!namesByKey.has(toJobKey(jobName))) namesByKey.set(toJobKey(jobName), jobName);
    }
    return [...namesByKey.values()];
}

// DB 의 1행 → 화면에 보낼 작업 상세
function toDetail(row) {
    return {
        systemId: row.system_id,
        systemName: row.system_nm ?? '',
        appCd: row.app_cd ?? '',
        jobDesc: row.job_desc ?? '',
        autoDiv: row.auto_div ?? '',
        parallelYn: row.parallel_yn ?? '',
        jobCycle: row.job_cycle ?? '',
        baseDay: row.base_day ?? '',
        jobPath: row.job_path ?? '',
        execParam: row.exec_param ?? '',
        onlineYn: row.online_yn ?? '',
        externalYn: row.external_yn ?? '',
    };
}

// 작업명 목록 → { jobId, detail } 목록. 엑셀에 자기 행이 없는 작업은 detail 이 null
async function addDetails(jobNames) {
    if (!jobNames.length) return [];
    const rows = await findOwnRows(jobNames);
    const rowsByKey = new Map(rows.map((row) => [toJobKey(row.job_id), row]));
    return jobNames.map((jobName) => {
        const row = rowsByKey.get(toJobKey(jobName));
        return { jobId: jobName, detail: row ? toDetail(row) : null };
    });
}

const tbatchChainNeighbor = {
    /**
     * 조건에 맞는 작업 목록 (최대 MAX_JOBS 개). 조건이 없으면 전체
     * @returns {Promise<{ scripts: { jobId: string, appCd: string, jobDesc: string }[], hasMore: boolean }>}
     */
    findScripts: async (conditions) => {
        const rows = await findJobRows(conditions);
        const scripts = rows.slice(0, MAX_JOBS).map((row) => ({ jobId: row.job_id, appCd: row.app_cd ?? '', jobDesc: row.job_desc ?? '' }));
        return { scripts, hasMore: rows.length > MAX_JOBS };
    },

    /**
     * 작업 1개의 상세와 선행(prev) / 후행(next) 작업
     * @returns {Promise<{ jobId: string, detail: object | null, prev: object[], next: object[] }>}
     */
    findNeighbors: async (jobId) => {
        const ownRows = await findOwnRows([jobId]);
        const mentionRows = await findMentionRows(jobId);
        const prevNames = uniqueJobNames([
            ...ownRows.flatMap((row) => splitJobNames(row.prev_jobs)),
            ...mentionRows.filter((row) => row.is_prev).map((row) => row.job_id),
        ]);
        const nextNames = uniqueJobNames([
            ...ownRows.flatMap((row) => splitJobNames(row.next_jobs)),
            ...mentionRows.filter((row) => row.is_next).map((row) => row.job_id),
        ]);
        const [job] = await addDetails([jobId]);
        return { ...job, prev: await addDetails(prevNames), next: await addDetails(nextNames) };
    },
};

export default tbatchChainNeighbor;
