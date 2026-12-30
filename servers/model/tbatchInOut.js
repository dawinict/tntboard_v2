// =============================================================
// tbatchInOut.js — 배치IN/OUT파일흐름 조회 (체인에서 이어진 Job 두 개를 한 줄로)
//
// 화면: src/lib/BatchInOutFlow.svelte
// 하는 일: 체인을 앞에서부터 조금 읽고 → 두 개씩 묶고 → 파일을 붙이고 → 조건에 맞는 것만 남김
//   한 번에 READ_TIME_MS 까지만 읽고, 어디까지 읽었는지(next)를 함께 돌려줍니다.
//   모자라면 화면이 next 부터 다시 요청합니다. 그래서 요청 하나는 항상 짧습니다.
// 관련 파일
//   tbatchInOutFind.js : 검색조건이 있을 때 읽을 체인을 먼저 좁히는 곳
//   tbatchInOutPair.js : 두 Job 의 파일을 비교하고 조건을 검사하는 곳 (DB 를 쓰지 않음)
// =============================================================
import mondb from '../db/dbconn.js';
import { findStart } from './tbatchInOutFind.js';
import { isFileMatch, isJobMatch, toPair } from './tbatchInOutPair.js';
import { splitJobIds, toJobKey } from './tbatchChainCommon.js';
import batchChainRelated from './tbatchChainRelated.js';

// ===== 설정 =====
const READ_TIME_MS = 250;     // 요청 한 번에 읽는 시간 (1000 = 1초)
const CHAINS_PER_READ = 20;   // 한 번에 읽는 체인 수
const PAIRS_PER_READ = 60;    // 파일을 한 번에 붙이는 묶음 수
const CHAIN_END = Number.MAX_SAFE_INTEGER;   // "이 체인은 끝까지 읽었음"을 나타내는 스텝 번호

// ---------- 1. 체인 읽기 ----------
// 읽을 체인 몇 개. 좁힌 체인(found)이 있으면 그 안에서, 없으면 전체에서 차례로 고름
async function pickChainIds(found, after) {
    if (found) {
        const start = after ? found.chainIds.indexOf(after.chainId) : 0;
        return start < 0 ? [] : found.chainIds.slice(start, start + CHAINS_PER_READ);
    }
    const rows = await mondb.query(
        'SELECT DISTINCT chain_id FROM batch_chain_step WHERE chain_id >= ? ORDER BY chain_id LIMIT ?',
        [after?.chainId ?? '', CHAINS_PER_READ],
    );
    return rows.map((row) => row.chain_id);
}

// 스텝 목록 → 이어진 두 개씩. 체인의 마지막 Job 은 다음 Job 이 없음(null)
function toNeighbors(steps) {
    return steps.map((left, index) => {
        const next = steps[index + 1];
        return { left, right: next?.chainId === left.chainId ? next : null };
    });
}

// 체인들의 이어진 두 스텝. after 까지는 이미 읽은 것이라 빼고, 좁힌 때는 찾은 Job 이 있는 것만 남김
async function readNeighbors(chainIds, found, after, useYn) {
    const rows = await mondb.query(
        `SELECT chain_id, step_seq, job_id FROM batch_chain_step WHERE chain_id IN (?) ${useYn ? 'AND use_yn = ?' : ''}`,
        useYn ? [chainIds, useYn] : [chainIds],
    );
    const order = new Map(chainIds.map((chainId, index) => [chainId, index]));
    const steps = rows
        .map((row) => ({ chainId: row.chain_id, stepSeq: Number(row.step_seq), jobId: row.job_id }))
        .sort((one, two) => order.get(one.chainId) - order.get(two.chainId) || one.stepSeq - two.stepSeq);
    const isRead = (step) => step.chainId === after?.chainId && step.stepSeq <= after.stepSeq;
    const isFound = (step) => !found || (step !== null && found.jobKeys.has(toJobKey(step.jobId)));
    return toNeighbors(steps).filter(({ left, right }) => !isRead(left) && (isFound(left) || isFound(right)));
}

// ---------- 2. 부서·업무·파일 붙이기 ----------
async function findByJobs(sql, jobIds) {
    const rows = [];
    for (const names of splitJobIds(jobIds)) rows.push(...await mondb.query(sql, [names]));
    return new Map(rows.reverse().map((row) => [toJobKey(row.jobId), row]));   // 같은 이름이 여러 개면 첫 줄을 씀
}

// 공통코드 → { bizDiv: Map(코드 → 줄), divCd: Map(코드 → 줄) }
async function findCodes() {
    const rows = await mondb.query(
        `SELECT parent_cd AS kind, code_id AS code, code_nm AS name, option_value1 AS deptCd
           FROM com_code WHERE parent_cd IN ('bizDiv', 'divCd') AND del_yn = 'N'`,
    );
    const pick = (kind) => new Map(rows.filter((row) => row.kind === kind).map((row) => [row.code, row]));
    return { bizDiv: pick('bizDiv'), divCd: pick('divCd') };
}

const getJobIds = (neighbors) => {
    const jobIds = neighbors.flatMap(({ left, right }) => (right ? [left.jobId, right.jobId] : [left.jobId]));
    return [...new Map(jobIds.map((jobId) => [toJobKey(jobId), jobId])).values()];
};

/** 스크립트명 목록 → Map(스크립트명 → 부서·업무·작업명). 업무코드는 배치작업목록에 있으면 그 값을 씀 */
async function findJobs(jobIds) {
    const codes = await findCodes();
    const batchJobs = await findByJobs(
        'SELECT JOB_ID AS jobId, JOB_NAME AS jobName, div_cd AS deptCd, biz_se_cd AS bizCd FROM batch_job_mst WHERE JOB_ID IN (?)', jobIds);
    const sources = await findByJobs(
        'SELECT file_name AS jobId, biz_se_cd AS bizCd FROM rsync_terastream_logs WHERE file_name IN (?) ORDER BY id', jobIds);
    return new Map(jobIds.map((jobId) => {
        const jobKey = toJobKey(jobId);
        const batchJob = batchJobs.get(jobKey);
        const bizCd = batchJob?.bizCd ?? sources.get(jobKey)?.bizCd ?? '';
        const biz = codes.bizDiv.get(bizCd);
        const deptCd = biz?.deptCd ?? batchJob?.deptCd ?? '';
        return [jobKey, {
            deptSeCd: deptCd, deptSeNm: codes.divCd.get(deptCd)?.name ?? null,
            bizSeCd: bizCd, bizSeNm: biz?.name ?? null,
            jobId, jobName: batchJob?.jobName ?? null,
        }];
    }));
}

// 부서·업무·Job명이 맞는 묶음만 남김. 파일을 붙이는 것보다 훨씬 빨라서 먼저 함
async function keepMatchedJobs(neighbors, filters) {
    const jobs = await findJobs(getJobIds(neighbors));
    return neighbors
        .map(({ left, right }) => ({ left: { ...left, ...toJob(left, jobs) }, right: right && { ...right, ...toJob(right, jobs) } }))
        .filter(({ left, right }) => isJobMatch(right ? [left, right] : [left], filters));
}

const toJob = (step, jobs) => ({ ...jobs.get(toJobKey(step.jobId)), jobId: step.jobId });   // 이름은 체인에 적힌 그대로

async function toPairs(neighbors, filters) {
    const files = await batchChainRelated.findSourceDetails(getJobIds(neighbors));
    return neighbors.map(({ left, right }) => toPair(left, right, files)).filter((pair) => isFileMatch(pair, filters));
}

// ---------- 3. 필요한 만큼 읽기 ----------
const tbatchInOut = {
    /**
     * after 다음부터 읽어 조건에 맞는 줄을 찾음. neededCount 개를 찾거나 READ_TIME_MS 가 지나면 멈춤
     * @returns {Promise<{ rows: object[], next: { chainId: string, stepSeq: number } | null }>} next 가 null 이면 끝까지 읽은 것
     */
    readMore: async (filters, after, neededCount) => {
        const found = await findStart(filters);   // null 이면 좁히지 못해 전체를 읽음
        const stopTime = Date.now() + READ_TIME_MS;
        const rows = [];
        const isEnough = () => rows.length >= neededCount || Date.now() > stopTime;
        let next = after;
        for (;;) {
            const chainIds = await pickChainIds(found, next);
            if (!chainIds.length) return { rows, next: null };

            const neighbors = await readNeighbors(chainIds, found, next, filters.useYn);
            const matched = neighbors.length ? await keepMatchedJobs(neighbors, filters) : [];
            for (let start = 0; start < matched.length; start += PAIRS_PER_READ) {
                if (isEnough()) return { rows, next };
                const group = matched.slice(start, start + PAIRS_PER_READ);
                rows.push(...await toPairs(group, filters));
                const { chainId, stepSeq } = group.at(-1).left;
                next = { chainId, stepSeq };
            }
            if (chainIds.length < CHAINS_PER_READ) return { rows, next: null };
            next = { chainId: chainIds.at(-1), stepSeq: CHAIN_END };
            if (isEnough()) return { rows, next };
        }
    },
};

export default tbatchInOut;
