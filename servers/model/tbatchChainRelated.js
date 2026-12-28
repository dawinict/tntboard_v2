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

const SAME_SOURCE = `L.biz_se_cd <=> S.biz_se_cd AND L.src_server <=> S.src_server AND L.tgt_server <=> S.tgt_server`;
const SAME_SOURCE_2 = `L.src_server <=> S.src_server AND L.tgt_server <=> S.tgt_server`;

// level 0: 찾은 쉘 / 1: 쉘의 참조 / 2: 호출이 가리키는 실제 파일 / 3: 그 파일의 참조
const RELATED_SQL = `
    WITH sh AS (
        SELECT id, file_name, biz_se_cd, src_server, tgt_server
          FROM rsync_terastream_logs
         WHERE file_name IN (?)
           AND file_ext = 'sh'
    ),
    lvl1 AS (
        SELECT S.id AS sh_id, S.file_name AS root_job_id, S.biz_se_cd, S.src_server, S.tgt_server,
               D.dep_id, D.ref_type, D.ref_target, D.match_key
          FROM sh S
          JOIN rsync_terastream_deps D ON D.log_id = S.id
    ),
    prog AS (
        SELECT S.root_job_id, S.dep_id, L.id AS log_id, L.file_name
          FROM lvl1 S
          JOIN rsync_terastream_logs L
            ON L.file_name = S.match_key
           AND (L.file_ext = S.ref_type OR (S.ref_type = 'sh_call' AND L.file_ext = 'sh'))
           AND ${SAME_SOURCE}
         WHERE S.ref_type IN ('sh_call', 'sql')
        UNION ALL
         SELECT S.root_job_id, S.dep_id, L.id, L.file_name
          FROM lvl1 S
          JOIN rsync_terastream_logs L
            ON L.file_ext IN ('cp', 'sqc')
           AND L.file_name IN (CONCAT(S.match_key, '.cp'), CONCAT(S.match_key, '.sqc'))
           AND ${SAME_SOURCE}
         WHERE S.ref_type = 'c_call'
        UNION ALL
         SELECT S.root_job_id, S.dep_id, L.id, L.file_name
          FROM lvl1 S
          JOIN rsync_terastream_logs L
            ON L.file_ext = 'ts'
           AND L.file_name LIKE CONCAT(REPLACE(S.match_key, '_', '\\\\_'), '\\\\_%')
           AND ${SAME_SOURCE_2}
         WHERE S.ref_type = 'ts_call'
    )
    -- level 0 행은 ref_type 자리에 업무구분, ref_target 자리에 서버쌍을 담아 돌려줌
    SELECT 0 AS lvl, CAST(id AS CHAR) AS dep_key, biz_se_cd AS ref_type,
           CONCAT(IFNULL(src_server, ''), ' → ', IFNULL(tgt_server, '')) AS ref_target, file_name,
           CAST(id AS CHAR) AS log_id, NULL AS ref_path, file_name AS root_job_id
      FROM sh
    UNION ALL
    SELECT 1, CAST(dep_id AS CHAR), ref_type, ref_target, NULL, NULL,
           CASE WHEN ref_type <> 'table' THEN fn_env_path(ref_target) END, root_job_id
      FROM lvl1
    UNION ALL
    SELECT 2, CAST(dep_id AS CHAR), NULL, NULL, file_name, CAST(log_id AS CHAR), NULL,
           root_job_id
      FROM prog
    UNION ALL
    SELECT 3, CAST(P.dep_id AS CHAR), D.ref_type, D.ref_target, P.file_name, NULL,
           CASE WHEN D.ref_type <> 'table' THEN fn_env_path(D.ref_target) END, P.root_job_id
      FROM prog P
      JOIN rsync_terastream_deps D ON D.log_id = P.log_id
`;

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
        .map((r) => ({ logId: r.log_id, name: r.file_name, bizSeCd: r.ref_type ?? '', servers: r.ref_target ?? '' }));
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
        inFiles: [...new Set(inFiles.map((file) => file.name))],
        outFiles: [...new Set(outFiles.map((file) => file.name))],
        filePaths,
    };
}

async function findSourceDetails(jobIds) {
    const sourceDetails = new Map(jobIds.map((jobId) => [
        toJobKey(jobId),
        { sourceNames: [], inFiles: [], outFiles: [], filePaths: {} },
    ]));
    for (const names of splitJobIds(jobIds)) {
        const rows = await mondb.query(RELATED_SQL, [names]);
        const rowsByJob = new Map();
        for (const row of rows) {
            const key = toJobKey(row.root_job_id);
            if (!rowsByJob.has(key)) rowsByJob.set(key, []);
            rowsByJob.get(key).push({ ...row, lvl: Number(row.lvl) });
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
        const rows = await mondb.query(RELATED_SQL, [[jobId]]);
        return toRelatedInfo(jobId, rows.map((r) => ({ ...r, lvl: Number(r.lvl) })));
    },
    findSourceDetails,
    findSourceNames: async (jobIds) => {
        const details = await findSourceDetails(jobIds);
        return new Map([...details].map(([jobId, info]) => [jobId, info.sourceNames]));
    },
};

export default tbatchChainRelated;
