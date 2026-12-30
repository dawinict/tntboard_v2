// =============================================================
// tbatchChainRelated.js — 스크립트(.sh)의 "연관정보" (연관 파일 / 테이블)
//
// rsync_terastream_logs(수집 소스) + rsync_terastream_deps(소스 안의 참조)를 따라갑니다.
//   1단계: 쉘 파일 자체의 참조            (ts_call, c_call, sh_call, sql, in_file, out_file, sql_text, table ...)
//   2단계: 쉘이 호출한 프로그램/SQL 파일의 참조 (연결 규칙은 tdependencyTrace.js 의 findTopDown 과 같음)
//       ts_call : file_ext='ts'           AND file_name LIKE '<match_key>\_%'
//       c_call  : file_ext IN ('cp','sqc') AND file_name IN ('<match_key>.cp', '<match_key>.sqc')
//       sh_call : file_ext='sh'           AND file_name = match_key
//       sql 등  : file_ext = ref_type     AND file_name = match_key
//
// - batch_chain_step 에는 업무구분·서버쌍이 없으므로 같은 쉘 이름의 수집 행을 모두 대상으로 하고,
//   2단계 파일은 쉘과 같은 업무구분(biz_se_cd)·서버쌍(src_server, tgt_server)에서만 찾습니다.
// - batch_chain_step 과 rsync_terastream_logs 는 정렬 규칙(collation)이 달라 직접 JOIN 하지 않고
//   스크립트명을 파라미터로 넘깁니다.
// - 한 쿼리로 JOIN 하면 수집 소스가 많은 DB 에서 인덱스를 못 쓰고 전체를 훑습니다.
//   그래서 "쉘 → 쉘의 참조 → 호출한 파일 → 그 파일의 참조" 를 나눠 조회하고, 찾을 이름은 값으로 넘깁니다.
//   rsync_terastream_logs 에 file_name 으로 시작하는 인덱스가 꼭 있어야 합니다.
// - file_content(대용량)는 읽지 않습니다.
// - 파일 참조가 "$$[환경변수]/..." 이면 DB 함수 fn_env_path(env_code 참조, working/14_fn_env_path.sql)로
//   바꾼 실제 경로를 path 로 함께 돌려줍니다.
// =============================================================
import mondb from '../db/dbconn.js';
import { splitJobIds, toJobKey } from './tbatchChainCommon.js';

/**
 * @typedef {{ type: string, name: string, via?: string, resolved?: boolean, logId?: string, path?: string }} RelatedFile
 *          path: name 이 "$$[환경변수]/..." 일 때 env_code 로 바꾼 실제 경로
 *          logId: 수집된 파일이면 rsync_terastream_logs.id (화면에서 눌러 file_content 를 볼 때 사용)
 *          type: TS | C | SH | SQL | SQL_TEXT | IN | OUT | (그 외 ref_type 대문자)
 * @typedef {{ name: string, access: string, via?: string }} RelatedTable   access: 수집 데이터에 없어서 ''
 * @typedef {{ logId: string, name: string, bizSeCd: string, servers: string }} ScriptSource  스크립트 본인의 수집 행
 * @typedef {{ jobId: string, scripts: ScriptSource[], files: RelatedFile[], tables: RelatedTable[], source: string, collected: number }} RelatedInfo
 *          collected: rsync_terastream_logs 에서 찾은 같은 이름의 쉘 수 (0 이면 아직 수집 안 된 스크립트)
 */

// 다음 단계 파일로 이어지는 참조 종류
const CALL_TYPES = ['ts_call', 'c_call', 'sh_call', 'sql'];

const FILE_TYPE = {
    ts_call: 'TS',
    c_call: 'C',
    sh_call: 'SH',
    sql: 'SQL',
    sql_text: 'SQL_TEXT',
    in_file: 'IN',
    out_file: 'OUT',
};
const fileType = (refType) => FILE_TYPE[refType] ?? String(refType ?? '').toUpperCase();

// ---------- 조회 ----------
const CALLS_PER_QUERY = 100;   // 호출한 파일을 한 번에 찾는 수

const SHELLS_SQL = `
    SELECT CAST(id AS CHAR) AS log_id, file_name, biz_se_cd, src_server, tgt_server
      FROM rsync_terastream_logs
     WHERE file_name IN (?)
       AND file_ext = 'sh'
     ORDER BY id
`;

const REFS_SQL = `
    SELECT CAST(log_id AS CHAR) AS log_id, CAST(dep_id AS CHAR) AS dep_key, ref_type, ref_target, match_key,
           CASE WHEN ref_type <> 'table' THEN fn_env_path(ref_target) END AS ref_path
      FROM rsync_terastream_deps
     WHERE log_id IN (?)
     ORDER BY dep_id
`;

// 호출 1개가 가리키는 파일. call_no 는 몇 번째 호출의 결과인지 알기 위한 번호
const calledFileSql = (nameCondition) => `
    (SELECT ? AS call_no, CAST(id AS CHAR) AS log_id, file_name
       FROM rsync_terastream_logs
      WHERE ${nameCondition}
        AND src_server <=> ?
        AND tgt_server <=> ?)
`;
const SAME_NAME_SQL = calledFileSql('file_name IN (?) AND file_ext IN (?) AND biz_se_cd <=> ?');
const TS_NAME_SQL = calledFileSql("file_name LIKE ? AND file_ext = 'ts'");   // TS 는 업무구분이 달라도 찾음

// 호출 종류별 찾는 조건 (연결 규칙은 파일 맨 위 설명 참고)
function toCalledFileQuery({ ref_type, match_key, biz_se_cd, src_server, tgt_server }, callNo) {
    if (ref_type === 'ts_call') {
        const namePrefix = `${match_key.replaceAll('_', '\\_')}\\_%`;
        return { sql: TS_NAME_SQL, params: [callNo, namePrefix, src_server, tgt_server] };
    }
    const [names, extensions] = {
        c_call: [[`${match_key}.cp`, `${match_key}.sqc`], ['cp', 'sqc']],
        sh_call: [[match_key], ['sh', 'sh_call']],
        sql: [[match_key], ['sql']],
    }[ref_type];
    return { sql: SAME_NAME_SQL, params: [callNo, names, extensions, biz_se_cd, src_server, tgt_server] };
}

// 같은 파일을 가리키는 호출은 한 번만 찾음
const callKey = (call) => JSON.stringify([call.ref_type, call.match_key, call.biz_se_cd, call.src_server, call.tgt_server]);

// 호출 목록 → Map(callKey → 찾은 파일들)
async function findCalledFiles(calls) {
    const uniqueCalls = [...new Map(calls.map((call) => [callKey(call), call])).values()];
    const filesByCall = new Map(uniqueCalls.map((call) => [callKey(call), []]));
    for (let start = 0; start < uniqueCalls.length; start += CALLS_PER_QUERY) {
        const group = uniqueCalls.slice(start, start + CALLS_PER_QUERY);
        const queries = group.map(toCalledFileQuery);
        const files = await mondb.query(queries.map((query) => query.sql).join(' UNION ALL '), queries.flatMap((query) => query.params));
        for (const file of files) filesByCall.get(callKey(group[Number(file.call_no)])).push(file);
    }
    return filesByCall;
}

// 파일 id 목록 → Map(id → 그 파일의 참조들)
async function findRefs(logIds) {
    const refsByLog = new Map(logIds.map((logId) => [logId, []]));
    for (const ids of splitJobIds(logIds)) {
        const refs = await mondb.query(REFS_SQL, [ids]);
        for (const ref of refs) refsByLog.get(ref.log_id).push(ref);
    }
    return refsByLog;
}

/**
 * 스크립트명 목록 → 화면 모양으로 바꾸기 전의 행들
 * lvl 0: 찾은 쉘 / 1: 쉘의 참조 / 2: 호출이 가리키는 실제 파일 / 3: 그 파일의 참조
 */
async function findRelatedRows(jobIds) {
    const shells = await mondb.query(SHELLS_SQL, [jobIds]);
    const shellRefs = await findRefs(shells.map((shell) => shell.log_id));
    const refs = shells.flatMap(({ file_name, biz_se_cd, src_server, tgt_server, log_id }) =>
        shellRefs.get(log_id).map((ref) => ({ ...ref, biz_se_cd, src_server, tgt_server, root_job_id: file_name })));

    const calls = refs.filter((ref) => CALL_TYPES.includes(ref.ref_type) && ref.match_key !== null);
    const filesByCall = await findCalledFiles(calls);
    const programs = calls.flatMap((call) =>
        filesByCall.get(callKey(call)).map((file) => ({ ...file, dep_key: call.dep_key, root_job_id: call.root_job_id })));
    const programRefs = await findRefs([...new Set(programs.map((program) => program.log_id))]);

    return [
        ...shells.map((shell) => ({ ...shell, lvl: 0, root_job_id: shell.file_name })),
        ...refs.map((ref) => ({ ...ref, lvl: 1 })),
        ...programs.map((program) => ({ ...program, lvl: 2 })),
        ...programs.flatMap(({ log_id, file_name, root_job_id }) =>
            programRefs.get(log_id).map((ref) => ({ ...ref, lvl: 3, file_name, root_job_id }))),
    ];
}

// 조회 결과 행 → 화면 모양 (중복 제거, 순서: 1단계 → 2단계)
function toRelatedInfo(jobId, rows) {
    const files = [];
    const tables = [];
    const seenFile = new Set();
    const seenTable = new Set();

    const addFile = (file) => {
        const key = `${file.type}|${file.name}|${file.via ?? ''}|${file.logId ?? ''}`;
        if (seenFile.has(key)) return;
        seenFile.add(key);
        files.push(file);
    };
    const addRef = (refType, refTarget, via, path) => {
        if (!refTarget) return;
        if (refType === 'table') {
            const key = `${refTarget}|${via ?? ''}`;
            if (seenTable.has(key)) return;
            seenTable.add(key);
            tables.push({ name: refTarget, access: '', ...(via ? { via } : {}) });
            return;
        }
        addFile({ type: fileType(refType), name: refTarget, ...(via ? { via } : {}), ...(path ? { path } : {}) });
    };

    // 스크립트 본인 (같은 이름이 여러 업무구분·서버쌍에 수집돼 있으면 여러 개)
    const scripts = rows
        .filter((r) => r.lvl === 0)
        .map((r) => ({ logId: r.log_id, name: r.file_name, bizSeCd: r.biz_se_cd ?? '', servers: `${r.src_server ?? ''} → ${r.tgt_server ?? ''}` }));
    const collected = scripts.length;
    const programsByDep = new Map();   // 호출 참조(dep) → 찾은 실제 파일들 (logId → 파일명)
    for (const r of rows) {
        if (r.lvl !== 2) continue;
        if (!programsByDep.has(r.dep_key)) programsByDep.set(r.dep_key, new Map());
        programsByDep.get(r.dep_key).set(r.log_id, r.file_name);
    }

    // 1단계: 쉘의 참조. 호출 참조는 실제 파일을 찾았으면 그 파일명으로, 못 찾았으면 참조 이름 그대로 표시
    for (const r of rows) {
        if (r.lvl !== 1) continue;
        if (CALL_TYPES.includes(r.ref_type)) {
            const programs = programsByDep.get(r.dep_key);
            if (programs?.size) {
                programs.forEach((name, logId) => addFile({ type: fileType(r.ref_type), name, logId, resolved: true }));
            } else {
                addFile({ type: fileType(r.ref_type), name: r.ref_target, resolved: false });
            }
        } else {
            addRef(r.ref_type, r.ref_target, undefined, r.ref_path);
        }
    }
    // 2단계: 호출한 파일의 참조 (via = 그 파일명)
    for (const r of rows) {
        if (r.lvl === 3) addRef(r.ref_type, r.ref_target, r.file_name, r.ref_path);
    }

    return { jobId, scripts, files, tables, source: 'db', collected };
}

export function toSourceDetails(info) {
    const sourceFiles = info.files.filter((file) => ['TS', 'C', 'SH', 'SQL'].includes(file.type));
    const inFiles = info.files.filter((file) => file.type === 'IN');
    const outFiles = info.files.filter((file) => file.type === 'OUT');
    const filePaths = {};
    for (const file of [...inFiles, ...outFiles]) {
        if (file.path) filePaths[file.name] = file.path;
    }
    return {
        sourceNames: [...new Set(sourceFiles.map((file) => file.name))],
        sourceSources: sourceFiles
            .filter((file) => file.logId)
            .map((file) => ({
                logId: file.logId,
                name: file.name,
                ext: file.name.includes('.') ? file.name.split('.').pop() : file.type.toLowerCase(),
            })),
        inFiles: [...new Set(inFiles.map((file) => file.name))],
        outFiles: [...new Set(outFiles.map((file) => file.name))],
        filePaths,
    };
}

async function findSourceDetails(jobIds) {
    const sourceDetails = new Map(jobIds.map((jobId) => [
        toJobKey(jobId),
        { sourceNames: [], sourceSources: [], inFiles: [], outFiles: [], filePaths: {} },
    ]));
    for (const names of splitJobIds(jobIds)) {
        const rows = await findRelatedRows(names);
        const rowsByJob = new Map();
        for (const row of rows) {
            const key = toJobKey(row.root_job_id);
            if (!rowsByJob.has(key)) rowsByJob.set(key, []);
            rowsByJob.get(key).push(row);
        }
        for (const jobId of names) {
            const info = toRelatedInfo(jobId, rowsByJob.get(toJobKey(jobId)) ?? []);
            sourceDetails.set(toJobKey(jobId), toSourceDetails(info));
        }
    }
    return sourceDetails;
}

const tbatchChainRelated = {
    /**
     * 스크립트 1개의 연관정보를 돌려줍니다.
     * @param {{ chainId?: string, jobId: string }} params
     * @returns {Promise<RelatedInfo>}
     */
    findRelatedInfo: async ({ jobId }) => {
        return toRelatedInfo(jobId, await findRelatedRows([jobId]));
    },
    findSourceDetails,
};

export default tbatchChainRelated;
