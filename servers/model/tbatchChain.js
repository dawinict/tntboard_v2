// =============================================================
// tbatchChain.js — 배치 체인 실행순서 조회
//
// 화면: 배치체인 (src/lib/BatchChainList.svelte)
// 순서: 건수 → 현재 페이지의 체인 (여기까지 tbatchChainCommon.js) → 그 체인의 스텝 → 스텝의 업무코드
// '자세히'의 연관 파일은 tbatchChainRelated.js 에서 처리합니다.
// =============================================================
import mondb from '../db/dbconn.js';
import { buildWhere, findChainPage, splitJobIds, toJobKey } from './tbatchChainCommon.js';

// 스크립트명 목록 → Map(스크립트명 → 업무코드). 수집된 스크립트만 들어 있음
async function findBizByJob(jobIds) {
    const bizByJob = new Map();
    for (const names of splitJobIds(jobIds)) {
        const sources = await mondb.query('SELECT file_name, biz_se_cd FROM rsync_terastream_logs WHERE file_name IN (?)', [names]);
        for (const source of sources) {
            const jobKey = toJobKey(source.file_name);
            if (!bizByJob.has(jobKey)) bizByJob.set(jobKey, source.biz_se_cd ?? '');
        }
    }
    return bizByJob;
}

// 체인의 스텝 전체. 화면의 '자세히'에서 모두 보여주려고 미사용 스텝도 가져옴
async function findSteps(chainIds) {
    return mondb.query(
        `SELECT chain_id, step_seq, job_id, use_yn, upd_dt
           FROM batch_chain_step
          WHERE chain_id IN (?)
          ORDER BY chain_id, step_seq`,
        [chainIds],
    );
}

// DB 의 스텝 1줄 → 화면에 보낼 모양
function toStep(step, bizByJob) {
    const jobKey = toJobKey(step.job_id);
    return {
        stepSeq: step.step_seq,
        jobId: step.job_id,
        useYn: step.use_yn,
        updDt: step.upd_dt,
        collected: bizByJob.has(jobKey),
        bizCd: bizByJob.get(jobKey) ?? '',
    };
}

async function findRows(chains) {
    if (!chains.length) return [];

    const steps = await findSteps(chains.map((chain) => chain.chain_id));
    const bizByJob = await findBizByJob(steps.map((step) => step.job_id));
    return chains.map((chain) => ({
        chainId: chain.chain_id,
        stepCnt: Number(chain.step_cnt),   // 사용여부 조건이 걸려 있으면 그 조건에 맞는 스텝 수
        updDt: chain.last_upd_dt,
        steps: steps.filter((step) => step.chain_id === chain.chain_id).map((step) => toStep(step, bizByJob)),
    }));
}

const tbatchChain = {
    /**
     * 체인 목록 1페이지 + 건수 + 각 체인의 전체 스텝
     * @returns {Promise<{ total: number, totalSteps: number, page: number, size: number, rows: object[] }>}
     */
    findPage: async ({ keyword = '', chainId = '', jobId = '', bizCd = '', useYn = 'Y', sort = 'upd', dir = 'desc', page = 1, size = 10 }) => {
        const where = await buildWhere({ keyword, chainId, jobId, bizCd, useYn });
        if (!where) return { total: 0, totalSteps: 0, page, size, rows: [] };

        const { chains, ...counts } = await findChainPage(where, { sort, dir, page, size });
        const rows = await findRows(chains);
        return { ...counts, page, size, rows };
    },
    /** 체인ID 목록 → 체인마다 전체 스텝 (배치IN/OUT파일흐름에서 사용) */
    findRowsForInOut: async (chainIds) => {
        const steps = await findSteps(chainIds);
        const bizByJob = await findBizByJob(steps.map((step) => step.job_id));
        return chainIds.map((chainId) => ({
            chainId,
            steps: steps.filter((step) => step.chain_id === chainId).map((step) => toStep(step, bizByJob)),
        }));
    },
};

export default tbatchChain;
