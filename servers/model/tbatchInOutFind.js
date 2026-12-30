// =============================================================
// tbatchInOutFind.js — 배치IN/OUT파일흐름의 검색조건으로 읽을 체인을 먼저 좁히기
//
// 순서: 조건에 맞는 스크립트명 찾기 → 그 스크립트가 들어 있는 체인 찾기
// 넉넉하게만 찾으면 됩니다. 정확한 검사는 tbatchInOutPair.js 의 검사가 다시 합니다.
// 맞는 것이 너무 많으면 좁히지 않습니다. 앞에서부터 읽어도 금방 채워지기 때문입니다.
// =============================================================
import mondb from '../db/dbconn.js';
import { likeContains, splitJobIds, toJobKey } from './tbatchChainCommon.js';

// ===== 설정 =====
const MAX_FOUND = 20000;          // 이보다 많이 맞으면 좁히지 않음
const KEEP_MS = 5 * 60 * 1000;    // 다음 페이지를 볼 때 다시 찾지 않도록 찾은 결과를 기억하는 시간
const MAX_KEPT = 30;              // 기억하는 검색 수
const CALL_TYPES = ['ts_call', 'c_call', 'sh_call', 'sql'];   // 다른 소스를 부르는 참조

const TOO_MANY = new Error('맞는 것이 너무 많음');
const kept = new Map();           // 검색조건 → { time, result }

// ---------- 찾기 도구 ----------
// 최대 MAX_FOUND 개까지 조회해 첫 열의 값만 돌려줌. 더 많으면 TOO_MANY 오류를 내서 바로 그만 찾음
async function findValues(sql, params) {
    const rows = await mondb.query({ sql: `${sql} LIMIT ${MAX_FOUND + 1}`, rowsAsArray: true }, params);
    if (rows.length > MAX_FOUND) throw TOO_MANY;
    return rows.map(([value]) => value);
}

// 값이 많을 때 500개씩 나눠 조회
async function findByValues(sql, values) {
    const found = [];
    for (const group of splitJobIds(values)) {
        const rows = await mondb.query({ sql, rowsAsArray: true }, [group]);
        found.push(...rows.map(([value]) => value));
    }
    return found;
}

// 파일명 → 이 파일을 부르는 쪽에 적혀 있을 수 있는 이름들. 예: JOB_A_1.ts → JOB_A_1.ts, JOB_A_1, JOB_A, JOB
export function toCallNames(fileName) {
    const names = [fileName];
    let rest = fileName.replace(/\.[^.]*$/, '');
    while (rest) {
        names.push(rest);
        rest = rest.slice(0, Math.max(0, rest.lastIndexOf('_')));
    }
    return names;
}

// 소스 파일명 → 그 파일 자신 + 그 파일을 부르는 스크립트
async function addCallers(fileNames) {
    const callerIds = await findByValues(
        `SELECT log_id FROM rsync_terastream_deps WHERE match_key IN (?) AND ref_type IN ('${CALL_TYPES.join("','")}')`,
        fileNames.flatMap(toCallNames),
    );
    return [...fileNames, ...await findFileNames(callerIds)];
}

const findFileNames = (logIds) => findByValues('SELECT file_name FROM rsync_terastream_logs WHERE id IN (?)', logIds);

// ---------- 스크립트가 들어 있는 체인 찾기 ----------
// 이 표에는 job_id 인덱스가 없어 한 번 찾을 때마다 전체를 훑음. 그래서 이름을 나누지 않고 한 번에 찾음
async function findChains(condition, value) {
    const rows = await mondb.query(
        `SELECT DISTINCT chain_id, job_id FROM batch_chain_step WHERE ${condition} LIMIT ${MAX_FOUND + 1}`, [value]);
    if (rows.length > MAX_FOUND) throw TOO_MANY;
    return rows;
}

const findChainsWithJobs = (jobNames) => (jobNames.length ? findChains('job_id IN (?)', [...new Set(jobNames)]) : []);

// ---------- 조건마다 찾기 ----------
// 체인의 스크립트명과 배치작업목록의 작업명에서 찾음. 둘은 상관없어 동시에 찾음
async function findByJobName(text) {
    const like = likeContains(text);
    const [chains, named] = await Promise.all([
        findChains('job_id LIKE ?', like),
        findValues('SELECT JOB_ID FROM batch_job_mst WHERE JOB_NAME LIKE ?', [like]),
    ]);
    return [...chains, ...await findChainsWithJobs(named)];
}

// 수집된 소스는 파일명으로, 아직 수집되지 않은 소스는 부르는 쪽에 적힌 이름으로 찾음. 둘은 상관없어 동시에 찾음
async function findBySourceName(text) {
    const like = likeContains(text);
    const [fileNames, callerIds] = await Promise.all([
        findValues('SELECT file_name FROM rsync_terastream_logs WHERE file_name LIKE ?', [like]),
        findValues('SELECT log_id FROM rsync_terastream_deps WHERE ref_type IN (?) AND ref_target LIKE ?', [CALL_TYPES, like]),
    ]);
    return findChainsWithJobs([...await addCallers(fileNames), ...await findFileNames(callerIds)]);
}

async function findByFile(refType, text) {
    const logIds = await findValues(
        'SELECT log_id FROM rsync_terastream_deps WHERE ref_type = ? AND ref_target LIKE ?', [refType, likeContains(text)]);
    return findChainsWithJobs(await addCallers(await findFileNames(logIds)));
}

async function findByBiz(deptCd, bizCd) {
    const bizCodes = bizCd ? [bizCd] : await findByValues(
        "SELECT code_id FROM com_code WHERE parent_cd = 'bizDiv' AND del_yn = 'N' AND option_value1 IN (?)", [deptCd]);
    // 이름을 읽기 전에 너무 많은지부터 봄. 업무코드 인덱스만 읽어 금방 끝남
    await findValues('SELECT biz_se_cd FROM rsync_terastream_logs WHERE biz_se_cd IN (?)', [[...bizCodes, '']]);
    const listed = await findValues('SELECT JOB_ID FROM batch_job_mst WHERE biz_se_cd IN (?) OR div_cd = ?', [[...bizCodes, ''], deptCd]);
    const collected = await findValues('SELECT file_name FROM rsync_terastream_logs WHERE biz_se_cd IN (?)', [[...bizCodes, '']]);
    return findChainsWithJobs([...listed, ...collected]);
}

// ---------- 읽을 체인 정하기 ----------
// 조건에 맞는 { chain_id, job_id } 목록. 앞의 조건부터 해 보고, 너무 많이 맞으면 다음 조건으로 좁힘. 끝까지 많으면 null
async function findFirst({ jobName, sourceName, inFile, outFile, deptCd, bizCd }) {
    const finders = [
        jobName && (() => findByJobName(jobName)),
        sourceName && (() => findBySourceName(sourceName)),
        inFile && (() => findByFile('in_file', inFile)),
        outFile && (() => findByFile('out_file', outFile)),
        (deptCd || bizCd) && (() => findByBiz(deptCd, bizCd)),
    ];
    for (const find of finders.filter(Boolean)) {
        try {
            return await find();
        } catch (error) {
            if (error !== TOO_MANY) throw error;
        }
    }
    return null;
}

/**
 * 읽을 체인과 찾은 스크립트. 조건이 없거나 맞는 것이 너무 많으면 null (전체를 앞에서부터 읽음)
 * @returns {Promise<{ chainIds: string[], jobKeys: Set<string> } | null>}
 */
export async function findStart({ jobName, sourceName, inFile, outFile, deptCd, bizCd }) {
    const filters = { jobName, sourceName, inFile, outFile, deptCd, bizCd };
    const key = JSON.stringify(filters);
    const old = kept.get(key);
    if (old && Date.now() - old.time < KEEP_MS) return old.result;

    const chains = await findFirst(filters);
    const result = chains && {
        chainIds: [...new Set(chains.map((chain) => chain.chain_id))].sort(),
        jobKeys: new Set(chains.map((chain) => toJobKey(chain.job_id))),
    };
    kept.delete(key);
    kept.set(key, { time: Date.now(), result });
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
    return result;
}
