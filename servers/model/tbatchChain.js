// =============================================================
// tbatchChain.js — 배치 체인 실행순서 조회 (batch_chain_step 테이블만 사용)
//
// 화면: 체인ID / 스크립트명 / 사용여부 조건, 머리글 정렬(체인ID·스텝 수·수정일자), 페이징
// 연관정보(파일/테이블)는 이 파일이 아니라 tbatchChainRelated.js 에서 처리합니다.
// =============================================================
import mondb from '../db/dbconn.js';

// 정렬 키 → 실제 SQL 식. 화면에서 받은 값을 SQL 에 그대로 넣지 않고 반드시 이 표를 거칩니다.
const SORT_COLUMNS = {
    chain: 'chain_id',
    cnt: 'step_cnt',
    upd: 'last_upd_dt',
};

// LIKE 검색어의 특수문자(\ % _)를 일반 문자로 취급하도록 이스케이프
const likeContains = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

// 조회 조건 → WHERE 절 (목록, 건수에서 공통 사용)
function buildWhere({ chainId, jobId, useYn }) {
    const conditions = [];
    const params = [];
    if (useYn) {
        conditions.push('use_yn = ?');
        params.push(useYn);
    }
    if (chainId) {
        conditions.push('chain_id LIKE ?');
        params.push(likeContains(chainId));
    }
    if (jobId) {
        // 스크립트명은 "그 스크립트가 한 번이라도 들어 있는 체인"을 찾는 조건 (사용여부와 무관하게 검색)
        conditions.push('chain_id IN (SELECT chain_id FROM batch_chain_step WHERE job_id LIKE ?)');
        params.push(likeContains(jobId));
    }
    return {
        sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
        params,
    };
}

const tbatchChain = {
    /**
     * 체인 목록 1페이지 + 건수 + 각 체인의 전체 스텝
     * @returns {{ total: number, totalSteps: number, page: number, size: number, rows: object[] }}
     */
    findPage: async ({ chainId = '', jobId = '', useYn = 'Y', sort = 'upd', dir = 'desc', page = 1, size = 10 }) => {
        const where = buildWhere({ chainId, jobId, useYn });
        const orderColumn = SORT_COLUMNS[sort] ?? SORT_COLUMNS.upd;
        const orderDir = dir === 'asc' ? 'ASC' : 'DESC';

        // 1) 조건에 맞는 전체 체인 수 / 스텝 수 (화면 상단 "체인 N건 / 스텝 N건", 페이저)
        const [counts] = await mondb.query(
            `SELECT COUNT(DISTINCT chain_id) AS total, COUNT(*) AS total_steps
               FROM batch_chain_step ${where.sql}`,
            where.params,
        );
        const total = Number(counts?.total ?? 0);
        const totalSteps = Number(counts?.total_steps ?? 0);

        // 2) 현재 페이지의 체인 (체인 단위로 LIMIT/OFFSET). 동률일 때는 체인ID 순으로 고정해 페이지가 흔들리지 않게 함
        const chains = await mondb.query(
            `SELECT chain_id,
                    COUNT(*)    AS step_cnt,
                    MAX(upd_dt) AS last_upd_dt
               FROM batch_chain_step ${where.sql}
              GROUP BY chain_id
              ORDER BY ${orderColumn} ${orderDir}, chain_id ASC
              LIMIT ? OFFSET ?`,
            [...where.params, size, (page - 1) * size],
        );

        // 3) 그 체인들의 스텝 전체 (미사용 스텝 포함: 열었을 때 전체 목록을 보여주기 위해)
        const stepsByChain = new Map();
        if (chains.length) {
            const steps = await mondb.query(
                `SELECT chain_id, step_seq, job_id, use_yn, upd_dt
                   FROM batch_chain_step
                  WHERE chain_id IN (?)
                  ORDER BY chain_id, step_seq`,
                [chains.map((row) => row.chain_id)],
            );
            for (const step of steps) {
                if (!stepsByChain.has(step.chain_id)) stepsByChain.set(step.chain_id, []);
                stepsByChain.get(step.chain_id).push({
                    stepSeq: step.step_seq,
                    jobId: step.job_id,
                    useYn: step.use_yn,
                    updDt: step.upd_dt,
                });
            }
        }

        return {
            total,
            totalSteps,
            page,
            size,
            rows: chains.map((row) => ({
                chainId: row.chain_id,
                stepCnt: Number(row.step_cnt),   // 사용여부 조건이 걸려 있으면 그 조건에 맞는 스텝 수
                updDt: row.last_upd_dt,
                steps: stepsByChain.get(row.chain_id) ?? [],
            })),
        };
    },
};

export default tbatchChain;
