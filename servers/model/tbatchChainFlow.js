// =============================================================
// tbatchChainFlow.js — 배치 체인 파일 흐름 (스텝마다 스크립트 / IN 파일 / OUT 파일)
//
// 화면: 배치체인 파일흐름 (src/lib/BatchChainFlow.svelte)
// 순서: 건수 → 현재 페이지의 체인 (여기까지 tbatchChainCommon.js) → 그 체인의 스텝 → 스텝의 IN/OUT 파일
// working/24_체인흐름_IN_OUT_조회.sql 의 B 쿼리와 같은 결과를 화면용으로 만듭니다. (스텝 수 제한 없음)
// =============================================================
import mondb from '../db/dbconn.js';
import { FILE_TYPES, buildWhere, findChainPage, splitJobIds, toJobKey } from './tbatchChainCommon.js';
import batchChain from './tbatchChain.js';
import batchChainRelated from './tbatchChainRelated.js';
import { readCandidateChainIds } from './tbatchInOutSearch.js';

// ---------- 배치IN/OUT파일흐름 설정 ----------
const CHAINS_PER_READ = 50;             // 한 번에 읽는 체인 수
const PAGE_TIME_LIMIT_MS = 10000;       // 화면 조회가 이 시간을 넘으면 찾은 것까지만 돌려줌 (1000 = 1초)
const EXPORT_TIME_LIMIT_MS = 60000;     // 엑셀용 조회의 시간 제한
const EXPORT_MAX_ROWS = 50000;          // 엑셀에 담는 최대 줄 수

// 체인의 스텝. 사용여부 조건은 스텝에도 적용 (B 쿼리의 a.use_yn = 'Y' 와 같음)
async function findSteps(chainIds, useYn) {
    return mondb.query(
        `SELECT chain_id, step_seq, job_id, use_yn
           FROM batch_chain_step
          WHERE chain_id IN (?) ${useYn ? 'AND use_yn = ?' : ''}
          ORDER BY chain_id, step_seq`,
        useYn ? [chainIds, useYn] : [chainIds],
    );
}

// 스크립트의 업무코드와 IN/OUT 파일. 파일이 없는 스크립트도 1줄은 나옴 (LEFT JOIN)
// ref_path: 환경변수 경로($$[...])를 env_code 로 바꾼 절대경로. env_code 에 없으면 NULL
async function findSourceFiles(names) {
    return mondb.query(
        `SELECT L.file_name, L.biz_se_cd, D.ref_type, D.ref_target,
                fn_env_path(D.ref_target) AS ref_path
           FROM rsync_terastream_logs L
           LEFT JOIN rsync_terastream_deps D
             ON D.log_id = L.id AND D.ref_type IN (?)
          WHERE L.file_name IN (?)`,
        [FILE_TYPES, names],
    );
}

// 조회한 1줄을 filesByJob 에 추가 (같은 파일이 여러 번 나와도 Set 이라 한 번만 남음)
function addSourceFile(filesByJob, source) {
    const jobKey = toJobKey(source.file_name);
    if (!filesByJob.has(jobKey)) {
        filesByJob.set(jobKey, { bizCd: source.biz_se_cd ?? '', inFiles: new Set(), outFiles: new Set(), filePaths: {} });
    }
    if (!source.ref_target) return;
    const files = filesByJob.get(jobKey);
    if (source.ref_type === 'in_file') files.inFiles.add(source.ref_target);
    else files.outFiles.add(source.ref_target);
    if (source.ref_path) files.filePaths[source.ref_target] = source.ref_path;
}

// 스크립트명 목록 → Map(스크립트명 → { bizCd, inFiles, outFiles, filePaths }). 수집된 스크립트만 들어 있음
async function findFilesByJob(jobIds) {
    const filesByJob = new Map();
    for (const names of splitJobIds(jobIds)) {
        const sources = await findSourceFiles(names);
        sources.forEach((source) => addSourceFile(filesByJob, source));
    }
    return filesByJob;
}

function toSortedList(files) {
    return [...(files ?? [])].sort((first, second) => first.localeCompare(second));
}

// DB 의 스텝 1줄 → 화면에 보낼 모양
function toStep(step, filesByJob) {
    const files = filesByJob.get(toJobKey(step.job_id));   // 수집되지 않은 스크립트면 undefined
    return {
        stepSeq: Number(step.step_seq),
        jobId: step.job_id,
        useYn: step.use_yn,
        collected: Boolean(files),
        bizCd: files?.bizCd ?? '',
        inFiles: toSortedList(files?.inFiles),
        outFiles: toSortedList(files?.outFiles),
        filePaths: files?.filePaths ?? {},
    };
}

// '복사' 버튼용 텍스트. B 쿼리와 같은 모양 (스텝 안은 줄바꿈, 스텝 사이는 '->')
function toFlowText(steps) {
    const stepTexts = steps.map((step) => [step.jobId, ...step.inFiles, ...step.outFiles].join('\n'));
    return stepTexts.join('\n->\n');
}

async function findRowsForChains(chains, useYn) {
    if (!chains.length) return [];

    const chainIds = chains.map((chain) => chain.chain_id);
    const allSteps = await findSteps(chainIds, useYn);
    const filesByJob = await findFilesByJob(allSteps.map((step) => step.job_id));
    return chainIds.map((chainId) => {
        const steps = allSteps.filter((step) => step.chain_id === chainId).map((step) => toStep(step, filesByJob));
        return { chainId, stepCnt: steps.length, steps, flowText: toFlowText(steps) };
    });
}

async function findInOutRows(chainIds) {
    const rows = await batchChain.findRowsForInOut(chainIds);

    const jobIds = rows.flatMap((row) => row.steps.map((step) => step.jobId));
    const sourceDetails = await batchChainRelated.findSourceDetails(jobIds);
    const sourceNames = new Map([...sourceDetails].map(([jobId, details]) => [jobId, details.sourceNames]));
    return {
        rows: rows.map((row) => ({
            ...row,
            steps: row.steps.map((step) => {
                const details = sourceDetails.get(toJobKey(step.jobId));
                return {
                    ...step,
                    stepSeq: Number(step.stepSeq),
                    inFiles: toSortedList(details?.inFiles),
                    outFiles: toSortedList(details?.outFiles),
                    filePaths: details?.filePaths ?? {},
                };
            }),
        })),
        sourceNames,
    };
}

async function findBatchMetadata(jobIds) {
    const metadata = new Map();
    for (const names of splitJobIds(jobIds)) {
        const rows = await mondb.query(
            `SELECT M.JOB_ID AS jobId, COALESCE(BIZ.option_value1, M.div_cd) AS deptSeCd, DEPT.code_nm AS deptSeNm,
                    M.biz_se_cd AS bizSeCd, BIZ.code_nm AS bizSeNm,
                    M.JOB_NAME AS jobName
               FROM batch_job_mst M
               LEFT JOIN com_code BIZ
                 ON BIZ.parent_cd = 'bizDiv'
                AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = M.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
                AND BIZ.del_yn = 'N'
               LEFT JOIN com_code DEPT
                 ON DEPT.parent_cd = 'divCd'
                AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = COALESCE(BIZ.option_value1, M.div_cd) COLLATE utf8mb4_uca1400_ai_ci
                AND DEPT.del_yn = 'N'
              WHERE M.JOB_ID IN (?)`,
            [names],
        );
        for (const row of rows) metadata.set(toJobKey(row.jobId), row);
    }
    return metadata;
}

async function findBusinessMetadata(bizCodes) {
    const businessMetadata = new Map();
    for (const codes of splitJobIds(bizCodes.filter(Boolean))) {
        const rows = await mondb.query(
            `SELECT BIZ.code_id AS bizSeCd, BIZ.code_nm AS bizSeNm,
                    BIZ.option_value1 AS deptSeCd, DEPT.code_nm AS deptSeNm
               FROM com_code BIZ
               LEFT JOIN com_code DEPT
                 ON DEPT.parent_cd = 'divCd'
                AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = BIZ.option_value1 COLLATE utf8mb4_uca1400_ai_ci
                AND DEPT.del_yn = 'N'
              WHERE BIZ.parent_cd = 'bizDiv'
                AND BIZ.code_id IN (?)
                AND BIZ.del_yn = 'N'`,
            [codes],
        );
        for (const row of rows) businessMetadata.set(String(row.bizSeCd).toLowerCase(), row);
    }
    return businessMetadata;
}

function matchesSearch(value, filter) {
    if (!filter) return true;
    return String(value ?? '').toLowerCase().includes(filter.toLowerCase());
}

function pairMatches(pair, filters) {
    const sides = [pair.left, pair.right].filter(Boolean);
    const isConnected = pair.sharedFiles.length > 0 || pair.reverseSharedFiles.length > 0;
    return (
        (!filters.department || sides.some((side) => matchesSearch(side.deptSeCd, filters.department) || matchesSearch(side.deptSeNm, filters.department))) &&
        (!filters.bizCode || sides.some((side) => matchesSearch(side.bizSeCd, filters.bizCode) || matchesSearch(side.bizSeNm, filters.bizCode))) &&
        (!filters.jobName || sides.some((side) => matchesSearch(side.jobId, filters.jobName) || matchesSearch(side.jobName, filters.jobName))) &&
        (!filters.sourceName || sides.some((side) => matchesSearch(side.sourceName, filters.sourceName))) &&
        (!filters.inFileName || sides.some((side) => side.inFiles.some((file) => matchesSearch(file, filters.inFileName)))) &&
        (!filters.outFileName || sides.some((side) => side.outFiles.some((file) => matchesSearch(file, filters.outFileName)))) &&
        (!filters.connectionStatus ||
            filters.connectionStatus === 'all' ||
            (filters.connectionStatus === 'connected' && isConnected) ||
            (filters.connectionStatus === 'unconnected' &&
                !isConnected &&
                pair.left.inFiles.length > 0 &&
                pair.left.outFiles.length > 0))
    );
}

export function buildAdjacentPairs(rows, metadata, businessMetadata, sourceNames, filters) {
    const pairs = [];
    for (const row of rows) {
        const steps = row.steps.map((step) => {
            const jobMetadata = metadata.get(toJobKey(step.jobId));
            const codeMetadata = businessMetadata.get(String(step.bizCd ?? '').toLowerCase());
            return {
                ...step,
                ...jobMetadata,
                bizSeCd: jobMetadata?.bizSeCd ?? step.bizCd ?? '',
                bizSeNm: jobMetadata?.bizSeNm ?? codeMetadata?.bizSeNm ?? null,
                deptSeCd: jobMetadata?.deptSeCd ?? codeMetadata?.deptSeCd ?? '',
                deptSeNm: jobMetadata?.deptSeNm ?? codeMetadata?.deptSeNm ?? null,
                jobName: jobMetadata?.jobName ?? null,
                sourceName: (sourceNames.get(toJobKey(step.jobId)) ?? []).join(', '),
            };
        });
        for (let index = 0; index < steps.length; index += 1) {
            const left = steps[index];
            const right = steps[index + 1] ?? null;
            const rightInputs = new Set((right?.inFiles ?? []).map((file) => file.trim().toLowerCase()));
            const sharedFiles = right
                ? [...new Set(left.outFiles.filter((file) => rightInputs.has(file.trim().toLowerCase())))]
                : [];
            const leftInputs = new Set(left.inFiles.map((file) => file.trim().toLowerCase()));
            const reverseSharedFiles = right
                ? [...new Set(right.outFiles.filter((file) => leftInputs.has(file.trim().toLowerCase())))]
                : [];
            const pair = {
                chainId: row.chainId,
                leftStepSeq: left.stepSeq,
                rightStepSeq: right?.stepSeq ?? null,
                sharedFiles,
                reverseSharedFiles,
                left,
                right,
            };
            if (pairMatches(pair, filters)) pairs.push(pair);
        }
    }
    return pairs;
}

// 체인 몇 개를 읽어 화면에 보일 인접 Job 쌍으로 바꿈
async function findPairs(chainIds, filters) {
    const { rows, sourceNames } = await findInOutRows(chainIds);
    const steps = rows.flatMap((row) => row.steps);
    const metadata = await findBatchMetadata(steps.map((step) => step.jobId));
    const businessMetadata = await findBusinessMetadata(steps.map((step) => step.bizCd));
    return buildAdjacentPairs(rows, metadata, businessMetadata, sourceNames, filters);
}

// 여러 체인에 똑같이 나오는 쌍을 한 번만 보여주려고 비교하는 값
function toPairKey(pair) {
    const toFileKeys = (files) => files.map((file) => file.trim().toLowerCase()).sort();
    return JSON.stringify([
        toJobKey(pair.left.jobId),
        pair.right ? toJobKey(pair.right.jobId) : null,
        toFileKeys(pair.sharedFiles),
        toFileKeys(pair.reverseSharedFiles),
    ]);
}

/**
 * 체인을 앞에서부터 조금씩 읽어, 필요한 수(neededCount)를 넘게 찾으면 멈춤
 * @returns {Promise<{ pairs: object[], hasMore: boolean, timedOut: boolean }>}
 *          hasMore: 아직 읽지 않은 체인이 있음 / timedOut: 시간 제한 때문에 멈춤
 */
async function collectPairs(filters, neededCount, timeLimitMs) {
    const deadline = Date.now() + timeLimitMs;
    const pairsByKey = new Map();
    for await (const chainIds of readCandidateChainIds(filters, CHAINS_PER_READ)) {
        const isEnough = pairsByKey.size > neededCount;
        const timedOut = !isEnough && Date.now() > deadline;
        if (isEnough || timedOut) return { pairs: [...pairsByKey.values()], hasMore: true, timedOut };

        for (const pair of await findPairs(chainIds, filters)) {
            const pairKey = toPairKey(pair);
            if (!pairsByKey.has(pairKey)) pairsByKey.set(pairKey, pair);
        }
    }
    return { pairs: [...pairsByKey.values()], hasMore: false, timedOut: false };
}

const tbatchChainFlow = {
    /**
     * 체인 목록 1페이지 + 건수 + 각 체인의 스텝별 IN/OUT 파일
     * @returns {Promise<{ total: number, totalSteps: number, page: number, size: number, rows: object[] }>}
     */
    findPage: async ({ keyword = '', chainId = '', jobId = '', bizCd = '', useYn = 'Y', sort = 'chain', dir = 'asc', page = 1, size = 10 }) => {
        const where = await buildWhere({ keyword, chainId, jobId, bizCd, useYn, searchFiles: true });
        if (!where) return { total: 0, totalSteps: 0, page, size, rows: [] };

        const { chains, ...counts } = await findChainPage(where, { sort, dir, page, size });
        const rows = await findRowsForChains(chains, useYn);
        return { ...counts, page, size, rows };
    },
    /**
     * 인접 Job 쌍 1페이지. 요청한 페이지를 채울 만큼만 읽음
     * @returns {Promise<{ total: number, hasMore: boolean, timedOut: boolean, page: number, size: number, rows: object[] }>}
     *          total: 지금까지 찾은 수. hasMore 가 true 면 실제로는 더 있을 수 있음
     */
    findInOutPage: async ({ useYn = 'Y', page = 1, size = 10, ...filters }) => {
        const start = (page - 1) * size;
        const { pairs, hasMore, timedOut } = await collectPairs({ useYn, ...filters }, start + size, PAGE_TIME_LIMIT_MS);
        return { total: pairs.length, hasMore, timedOut, page, size, rows: pairs.slice(start, start + size) };
    },
    /** 엑셀용. 최대 EXPORT_MAX_ROWS 줄까지. isCut 이 true 면 일부만 담긴 것 */
    findInOutExport: async (filters) => {
        const { pairs, hasMore } = await collectPairs(filters, EXPORT_MAX_ROWS, EXPORT_TIME_LIMIT_MS);
        return { isCut: hasMore || pairs.length > EXPORT_MAX_ROWS, rows: pairs.slice(0, EXPORT_MAX_ROWS) };
    },
};

export default tbatchChainFlow;
