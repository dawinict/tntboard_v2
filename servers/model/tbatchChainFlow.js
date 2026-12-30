// =============================================================
// tbatchChainFlow.js — 배치 체인 파일 흐름 (스텝마다 스크립트 / IN 파일 / OUT 파일)
//
// 화면: 배치체인 파일흐름 (src/lib/BatchChainFlow.svelte)
// 순서: 건수 → 현재 페이지의 체인 (여기까지 tbatchChainCommon.js) → 그 체인의 스텝 → 스텝의 IN/OUT 파일
// IN/OUT 파일은 스크립트(.sh)에 적힌 것과, 스크립트가 부르는 TS·C 등의 소스 안에 적힌 것을 모두 보여줍니다.
// 부르는 소스를 찾는 규칙은 '자세히'와 같습니다. (tbatchChainRelated.js)
// =============================================================
import mondb from '../db/dbconn.js';
import { FILE_TYPES, buildWhere, findChainPage, splitJobIds, toJobKey } from './tbatchChainCommon.js';
import batchChainRelated from './tbatchChainRelated.js';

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

// 스크립트가 부르는 TS·C 등의 소스 안에 있는 파일을 filesByJob 에 추가. 수집되지 않은 스크립트는 건너뜀
async function addCalledSourceFiles(filesByJob, names) {
    const detailsByJob = await batchChainRelated.findSourceDetails(names);
    for (const [jobKey, details] of detailsByJob) {
        const files = filesByJob.get(jobKey);
        if (!files) continue;
        details.inFiles.forEach((file) => files.inFiles.add(file));
        details.outFiles.forEach((file) => files.outFiles.add(file));
        Object.assign(files.filePaths, details.filePaths);
    }
}

// 스크립트명 목록 → Map(스크립트명 → { bizCd, inFiles, outFiles, filePaths }). 수집된 스크립트만 들어 있음
async function findFilesByJob(jobIds) {
    const filesByJob = new Map();
    for (const names of splitJobIds(jobIds)) {
        const sources = await findSourceFiles(names);
        sources.forEach((source) => addSourceFile(filesByJob, source));
        await addCalledSourceFiles(filesByJob, names);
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

// '복사' 버튼용 텍스트. 화면에 보이는 파일이 모두 들어감 (스텝 안은 줄바꿈, 스텝 사이는 '->')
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
};

export default tbatchChainFlow;
