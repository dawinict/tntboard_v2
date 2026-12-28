import mondb from '../db/dbconn.js';

const dependencyMatchesFile = (targetExpression, typeExpression, fileAlias) => {
    const projectName = `SUBSTRING_INDEX(
        TRIM(TRAILING '/' FROM REPLACE(${targetExpression}, CHAR(92), '/')),
        '/',
        -1
    )`;
    const projectPrefix = `CONCAT('TSP-', ${projectName}, '_')`;

    return `(
        (
            ${targetExpression} LIKE CONCAT('%', ${fileAlias}.file_name)
            AND (
                LOWER(${fileAlias}.file_ext) = LOWER(${typeExpression})
                OR (${typeExpression} = 'ts_call' AND LOWER(${fileAlias}.file_ext) = 'ts')
                OR (${typeExpression} = 'sh_call' AND LOWER(${fileAlias}.file_ext) = 'sh')
            )
        )
        OR (
            ${typeExpression} = 'ts_call'
            AND LOWER(${fileAlias}.file_ext) = 'ts'
            AND LEFT(${fileAlias}.file_name, LENGTH(${projectPrefix})) = ${projectPrefix}
        )
    )`;
};

const businessCodeFilter = (column, bizSeCd, deptSeCd) => {
    if (bizSeCd) {
        return { sql: `AND ${column} = ?`, params: [bizSeCd] };
    }
    if (deptSeCd) {
        return {
            sql: `AND ${column} IN (
                SELECT CODE.code_id COLLATE utf8mb4_uca1400_ai_ci
                FROM com_code CODE
                WHERE CODE.parent_cd = 'bizDiv'
                  AND CODE.option_value1 = ?
                  AND CODE.use_yn = 'Y'
                  AND CODE.del_yn = 'N'
            )`,
            params: [deptSeCd]
        };
    }
    return { sql: '', params: [] };
};

const serverFilter = (alias, srcServer, tgtServer) => {
    if (!srcServer && !tgtServer) return { sql: '', params: [] };
    if (!srcServer || !tgtServer) throw new Error('AS-IS/TO-BE 서버 조합을 함께 입력해 주세요.');
    return {
        sql: `AND ${alias}.src_server = ? AND ${alias}.tgt_server = ?`,
        params: [srcServer, tgtServer]
    };
};

const buildTopDownQuery = ({
    fileName,
    refType = '',
    bizSeCd = '',
    deptSeCd = '',
    srcServer,
    tgtServer,
    rootIds,
    limit,
    offset
}) => {
    const codeFilter = businessCodeFilter('L.biz_se_cd', bizSeCd, deptSeCd);
    const rootServerFilter = serverFilter('L', srcServer, tgtServer);
    const childServerFilter = serverFilter('L', srcServer, tgtServer);
    const rootIdFilter = rootIds?.length
        ? `AND L.id IN (${rootIds.map(() => '?').join(', ')})`
        : '';
    const rootLimit = limit === undefined ? '' : 'LIMIT ? OFFSET ?';
    const rootLimitParams = limit === undefined ? [] : [limit, offset];

    return {
        sql: `
            WITH root_sh AS (
                SELECT
                    L.id AS root_id,
                    L.file_name AS root_file_name,
                    L.biz_se_cd AS root_biz_se_cd,
                    L.file_ext AS root_file_ext
                FROM rsync_terastream_logs L
                WHERE 1 = 1
                  ${rootServerFilter.sql}
                  AND LOWER(L.file_ext) = 'sh'
                  AND EXISTS (
                    SELECT JOB_ID
                      FROM BATCH_JOB_MST m
                     WHERE L.file_name = M.BATCH_EXEC_FILE
                       AND L.BIZ_SE_CD = M.BIZ_SE_CD
                  )
                  AND L.file_name LIKE CONCAT('%', ?, '%')
                  ${codeFilter.sql}
                  ${rootIdFilter}
                ORDER BY L.id
                ${rootLimit}
            ),
            level_one AS (
                SELECT
                    2 AS depth,
                    R.root_id,
                    R.root_file_name,
                    R.root_biz_se_cd,
                    CAST(R.root_id AS CHAR) AS parent_log_id,
                    CAST(NULL AS UNSIGNED) AS parent_node_id,
                    D.dep_id AS node_id,
                    R.root_file_name AS parent_file_name,
                    R.root_file_ext AS parent_file_ext,
                    D.ref_target AS current_target,
                    D.ref_type AS current_target_type,
                    D.match_key AS current_match_key,
                    CAST(LPAD(D.dep_id, 10, '0') AS CHAR(4000)) AS sort_path,
                    CAST(NULL AS CHAR(4000)) AS parent_sort_path
                FROM root_sh R
                LEFT OUTER JOIN rsync_terastream_deps D ON D.log_id = R.root_id
            ),
            level_two AS (
                SELECT
                    3 AS depth,
                    T.root_id,
                    T.root_file_name,
                    T.root_biz_se_cd,
                    CAST(L.id AS CHAR) AS parent_log_id,
                    T.node_id AS parent_node_id,
                    D.dep_id AS node_id,
                    L.file_name AS parent_file_name,
                    L.file_ext AS parent_file_ext,
                    D.ref_target AS current_target,
                    D.ref_type AS current_target_type,
                    D.match_key AS current_match_key,
                    CAST(CONCAT(T.sort_path, ' > ', LPAD(IFNULL(D.dep_id,'9999'), 10, '0')) AS CHAR(4000)) AS sort_path,
                    T.sort_path AS parent_sort_path
                FROM level_one T
                STRAIGHT_JOIN rsync_terastream_logs L
                  ON L.file_name = T.current_match_key
                 AND (
                      L.file_ext = T.current_target_type
                      OR (T.current_target_type = 'sh_call' AND L.file_ext = 'sh')
                 )
                 ${childServerFilter.sql}
                LEFT JOIN rsync_terastream_deps D ON D.log_id = L.id
                WHERE T.current_target_type NOT IN ('c_call', 'ts_call')

                UNION ALL

                SELECT
                    3 AS depth,
                    T.root_id,
                    T.root_file_name,
                    T.root_biz_se_cd,
                    CAST(L.id AS CHAR) AS parent_log_id,
                    T.node_id AS parent_node_id,
                    D.dep_id AS node_id,
                    L.file_name AS parent_file_name,
                    L.file_ext AS parent_file_ext,
                    D.ref_target AS current_target,
                    D.ref_type AS current_target_type,
                    D.match_key AS current_match_key,
                    CAST(CONCAT(T.sort_path, ' > ', LPAD(IFNULL(D.dep_id,'9999'), 10, '0')) AS CHAR(4000)) AS sort_path,
                    T.sort_path AS parent_sort_path
                FROM level_one T
                STRAIGHT_JOIN rsync_terastream_logs L
                  ON L.file_ext IN ('cp', 'sqc')
                 AND L.file_name IN (
                      CONCAT(T.current_match_key, '.cp'),
                      CONCAT(T.current_match_key, '.sqc')
                 )
                 ${childServerFilter.sql}
                LEFT JOIN rsync_terastream_deps D ON D.log_id = L.id
                WHERE T.current_target_type = 'c_call'

                UNION ALL

                SELECT
                    3 AS depth,
                    T.root_id,
                    T.root_file_name,
                    T.root_biz_se_cd,
                    CAST(L.id AS CHAR) AS parent_log_id,
                    T.node_id AS parent_node_id,
                    D.dep_id AS node_id,
                    L.file_name AS parent_file_name,
                    L.file_ext AS parent_file_ext,
                    D.ref_target AS current_target,
                    D.ref_type AS current_target_type,
                    D.match_key AS current_match_key,
                    CAST(CONCAT(T.sort_path, ' > ', LPAD(IFNULL(D.dep_id,'9999'), 10, '0')) AS CHAR(4000)) AS sort_path,
                    T.sort_path AS parent_sort_path
                FROM level_one T
                STRAIGHT_JOIN rsync_terastream_logs L
                  ON L.file_ext = 'ts'
                 AND L.file_name LIKE CONCAT(T.current_match_key, '%')
                 ${childServerFilter.sql}
                LEFT JOIN rsync_terastream_deps D ON D.log_id = L.id
                WHERE T.current_target_type = 'ts_call'
            ),
            all_levels AS (
                SELECT * FROM level_one
                UNION ALL
                SELECT * FROM level_two
            )
            SELECT
                T.depth AS depth,
                ROW_NUMBER() OVER (ORDER BY T.root_id, T.sort_path) AS node_seq,
                T.parent_node_id AS parent_node_id,
                T.node_id AS node_id,
                CASE
                    WHEN T.depth = 2 AND EXISTS (
                        SELECT 1
                        FROM level_two CHILD
                        WHERE CHILD.root_id = T.root_id
                          AND CHILD.parent_node_id = T.node_id
                    ) THEN 'Y'
                    ELSE 'N'
                END AS has_child_flag,
                T.root_id AS root_id,
                T.root_file_name AS root_file_name,
                T.root_biz_se_cd AS root_biz_se_cd,
                T.parent_log_id AS parent_log_id,
                BIZ_CODE.code_nm AS root_biz_se_nm,
                DEPT_CODE.code_nm AS root_dept_nm,
                T.parent_file_name AS parent_file_name,
                T.parent_file_ext AS parent_file_ext,
                T.current_target AS current_target,
                T.current_target_type AS current_target_type,
                T.sort_path AS sort_path,
                T.parent_sort_path AS parent_sort_path
            FROM all_levels T
            LEFT JOIN com_code BIZ_CODE
              ON BIZ_CODE.parent_cd = 'bizDiv'
             AND BIZ_CODE.code_id = T.root_biz_se_cd COLLATE utf8mb4_general_ci
             AND BIZ_CODE.del_yn = 'N'
            LEFT JOIN com_code DEPT_CODE
              ON DEPT_CODE.parent_cd = 'divCd'
             AND DEPT_CODE.code_id = BIZ_CODE.option_value1
             AND DEPT_CODE.del_yn = 'N'
            WHERE (? = '' OR T.current_target_type = ?)
            ORDER BY T.root_id, T.sort_path
        `,
        params: [
            ...rootServerFilter.params,
            fileName,
            ...codeFilter.params,
            ...(rootIds ?? []),
            ...rootLimitParams,
            ...childServerFilter.params,
            ...childServerFilter.params,
            ...childServerFilter.params,
            refType,
            refType
        ]
    };
};

const tdependencyTrace = {
    findServerPairs: async () => {
        const rows = await mondb.query(`
            SELECT DISTINCT
                src_server AS srcServer,
                tgt_server AS tgtServer
            FROM rsync_terastream_logs
            WHERE src_server IS NOT NULL AND src_server <> ''
              AND tgt_server IS NOT NULL AND tgt_server <> ''
            ORDER BY src_server, tgt_server
        `);
        return rows;
    },

    findBusinessCodeSummary: async () => {
        const rows = await mondb.query(`
            SELECT
                BIZ.code_id AS biz_se_cd,
                BIZ.code_nm AS biz_se_nm,
                DEPT.code_nm AS dept_se_nm,
                COALESCE(SOURCE_COUNTS.sh_count, 0) AS sh_count,
                COALESCE(SOURCE_COUNTS.ts_count, 0) AS ts_count,
                COALESCE(SOURCE_COUNTS.cp_count, 0) AS cp_count,
                COALESCE(SOURCE_COUNTS.sqc_count, 0) AS sqc_count,
                COALESCE(BATCH_COUNTS.jas_count, 0) AS jas_count,
                COALESCE(FILE_COUNTS.file_count, 0) AS file_count
            FROM com_code BIZ
            LEFT JOIN com_code DEPT
              ON DEPT.parent_cd = 'divCd'
             AND DEPT.code_id = BIZ.option_value1
             AND DEPT.use_yn = 'Y'
             AND DEPT.del_yn = 'N'
            LEFT JOIN (
                SELECT
                    L.biz_se_cd,
                    COUNT(DISTINCT CASE WHEN LOWER(L.file_ext) = 'sh' THEN L.id END) AS sh_count,
                    COUNT(DISTINCT CASE WHEN LOWER(L.file_ext) = 'ts' THEN L.id END) AS ts_count,
                    COUNT(DISTINCT CASE WHEN LOWER(L.file_ext) = 'cp' THEN L.id END) AS cp_count,
                    COUNT(DISTINCT CASE WHEN LOWER(L.file_ext) = 'sqc' THEN L.id END) AS sqc_count
                FROM rsync_terastream_logs L
                WHERE LOWER(L.file_ext) IN ('sh', 'ts', 'cp', 'sqc')
                GROUP BY L.biz_se_cd
            ) SOURCE_COUNTS
              ON SOURCE_COUNTS.biz_se_cd = BIZ.code_id COLLATE utf8mb4_general_ci
            LEFT JOIN (
                SELECT
                    M.biz_se_cd,
                    COUNT(DISTINCT M.JOB_ID) AS jas_count
                FROM batch_job_mst M
                GROUP BY M.biz_se_cd
            ) BATCH_COUNTS
              ON BATCH_COUNTS.biz_se_cd = BIZ.code_id COLLATE utf8mb4_general_ci
            LEFT JOIN (
                SELECT
                    L.biz_se_cd,
                    COUNT(DISTINCT BINARY D.ref_target) AS file_count
                FROM rsync_terastream_deps D
                JOIN rsync_terastream_logs L
                  ON L.id = D.log_id
                WHERE D.ref_type IN ('in_file', 'out_file')
                  AND D.ref_target IS NOT NULL
                  AND TRIM(D.ref_target) <> ''
                GROUP BY L.biz_se_cd
            ) FILE_COUNTS
              ON FILE_COUNTS.biz_se_cd = BIZ.code_id COLLATE utf8mb4_general_ci
            WHERE BIZ.parent_cd = 'bizDiv'
              AND BIZ.use_yn = 'Y'
              AND BIZ.del_yn = 'N'
            ORDER BY DEPT.code_nm, BIZ.code_nm, BIZ.code_id
        `);
        return rows;
    },

    findReferenceTypes: async () => {
        const rows = await mondb.query(`
            SELECT DISTINCT ref_type AS refType
            FROM rsync_terastream_deps
            WHERE ref_type IS NOT NULL AND ref_type <> ''
            ORDER BY ref_type
        `);
        return rows;
    },

    findFileContent: async (logId) => {
        const rows = await mondb.query(`
            SELECT file_content
            FROM rsync_terastream_logs
            WHERE id = ?
        `, [logId]);
        return rows[0] ?? null;
    },

    findTopDown: async ({ fileName, refType = '', bizSeCd = '', deptSeCd = '', srcServer, tgtServer }) => {
        const query = buildTopDownQuery({
            fileName, refType, bizSeCd, deptSeCd, srcServer, tgtServer
        });
        return mondb.query(query.sql, query.params);
    },

    findTopDownPage: async ({
        fileName,
        refType = '',
        bizSeCd = '',
        deptSeCd = '',
        srcServer,
        tgtServer,
        afterRootId,
        limit
    }) => {
        const codeFilter = businessCodeFilter('L.biz_se_cd', bizSeCd, deptSeCd);
        const rootServerFilter = serverFilter('L', srcServer, tgtServer);
        const rootRows = await mondb.query(`
            SELECT CAST(L.id AS CHAR) AS root_id
            FROM rsync_terastream_logs L
            WHERE 1 = 1
              ${rootServerFilter.sql}
              AND LOWER(L.file_ext) = 'sh'
              AND EXISTS (
                    SELECT JOB_ID
                      FROM BATCH_JOB_MST m
                     WHERE L.file_name = M.BATCH_EXEC_FILE
                       AND L.BIZ_SE_CD = M.BIZ_SE_CD
                  )
              AND L.file_name LIKE CONCAT('%', ?, '%')
              ${codeFilter.sql}
              AND L.id > ?
            ORDER BY L.id
            LIMIT ?
        `, [...rootServerFilter.params, fileName, ...codeFilter.params, afterRootId, limit + 1]);
        const hasNextPage = rootRows.length > limit;
        const pageRootIds = rootRows.slice(0, limit).map((row) => String(row.root_id));
        if (!pageRootIds.length) {
            return { rows: [], rootCount: 0, hasNextPage: false, nextAfterRootId: null };
        }

        const query = buildTopDownQuery({
            fileName,
            refType,
            bizSeCd,
            deptSeCd,
            srcServer,
            tgtServer,
            rootIds: pageRootIds
        });
        return {
            rows: await mondb.query(query.sql, query.params),
            rootCount: pageRootIds.length,
            hasNextPage,
            nextAfterRootId: pageRootIds[pageRootIds.length - 1]
        };
    },

    countTopDownRoots: async ({ fileName, bizSeCd = '', deptSeCd = '', srcServer, tgtServer }) => {
        const codeFilter = businessCodeFilter('L.biz_se_cd', bizSeCd, deptSeCd);
        const rootServerFilter = serverFilter('L', srcServer, tgtServer);
        const rows = await mondb.query(`
            SELECT COUNT(*) AS rootCount
            FROM rsync_terastream_logs L
            WHERE 1 = 1
              ${rootServerFilter.sql}
              AND LOWER(L.file_ext) = 'sh'
              AND L.file_name LIKE CONCAT('%', ?, '%')
              ${codeFilter.sql}
        `, [...rootServerFilter.params, fileName, ...codeFilter.params]);
        return Number(rows[0]?.rootCount ?? 0);
    },

    findTopDownExportBatch: async ({
        fileName,
        refType = '',
        bizSeCd = '',
        deptSeCd = '',
        srcServer,
        tgtServer,
        limit,
        offset
    }) => {
        const query = buildTopDownQuery({
            fileName,
            refType,
            bizSeCd,
            deptSeCd,
            srcServer,
            tgtServer,
            limit,
            offset
        });
        return mondb.query(query.sql, query.params);
    },

    findTopDownTransferStatus: async ({ rootIds, srcServer, tgtServer }) => {
        const placeholders = rootIds.map(() => '?').join(', ');
        return mondb.query(`
            WITH RECURSIVE file_tree AS (
                SELECT
                    L.id AS root_id,
                    L.id AS file_id,
                    0 AS depth,
                    CAST(CONCAT('|', L.id, '|') AS CHAR(4000)) AS visited_log_ids
                FROM rsync_terastream_logs L
                WHERE L.id IN (${placeholders})
                  AND L.src_server = ?
                  AND L.tgt_server = ?
                  AND LOWER(L.file_ext) = 'sh'

                UNION ALL

                SELECT
                    T.root_id,
                    CHILD.id AS file_id,
                    T.depth + 1 AS depth,
                    CAST(CONCAT(T.visited_log_ids, CHILD.id, '|') AS CHAR(4000)) AS visited_log_ids
                FROM file_tree T
                JOIN rsync_terastream_deps D ON D.log_id = T.file_id
                JOIN rsync_terastream_logs CHILD
                  ON ${dependencyMatchesFile('D.ref_target', 'D.ref_type', 'CHILD')}
                 AND CHILD.src_server = ?
                 AND CHILD.tgt_server = ?
                WHERE T.depth < 100
                  AND LOCATE(CONCAT('|', CHILD.id, '|'), T.visited_log_ids) = 0
            ),
            resolved_files AS (
                SELECT root_id, file_id, MIN(depth) AS depth
                FROM file_tree
                GROUP BY root_id, file_id
            ),
            ranked_history AS (
                SELECT
                    F.root_id,
                    F.depth,
                    ROOT.file_name AS root_file_name,
                    FILE.file_path,
                    FILE.file_name,
                    FILE.file_ext,
                    H.trns_se AS latest_trns_se,
                    H.trns_dt AS latest_trns_dt,
                    H.trns_deg AS latest_trns_deg,
                    ROW_NUMBER() OVER (
                        PARTITION BY F.root_id, F.file_id
                        ORDER BY H.trns_dt DESC, H.trns_deg DESC
                    ) AS history_rank
                FROM resolved_files F
                JOIN rsync_terastream_logs ROOT ON ROOT.id = F.root_id
                JOIN rsync_terastream_logs FILE ON FILE.id = F.file_id
                LEFT JOIN trns_hist_dtl H
                  ON H.file_path COLLATE utf8mb4_uca1400_ai_ci = FILE.file_path
                 AND H.file_nm COLLATE utf8mb4_uca1400_ai_ci = FILE.file_name
                 AND H.file_ext COLLATE utf8mb4_uca1400_ai_ci = FILE.file_ext
                 AND H.trns_se = 't01'
            )
            SELECT root_id, depth, root_file_name, file_path, file_name,
                   file_ext, latest_trns_dt, latest_trns_deg,
                   COALESCE(C.code_nm, R.latest_trns_se) AS latest_trns_se_nm
            FROM ranked_history R
            LEFT JOIN com_code C
              ON C.parent_cd = 'transSe'
             AND C.code_id = R.latest_trns_se
             AND C.del_yn = 'N'
            WHERE R.history_rank = 1
            ORDER BY R.root_file_name, R.depth, R.file_path, R.file_name, R.file_ext
        `, [...rootIds, srcServer, tgtServer, srcServer, tgtServer]);
    },

    findBottomUp: async ({ targetName, bizSeCd = '', deptSeCd = '', srcServer, tgtServer }) => {
        const codeFilter = businessCodeFilter('TABLE_LOG.biz_se_cd', bizSeCd, deptSeCd);
        const rows = await mondb.query(`
            SELECT
                TABLE_LOG.biz_se_cd AS biz_se_cd,
                BIZ_CODE.code_nm AS biz_se_nm,
                DEPT_CODE.code_nm AS dept_se_nm,
                D3.ref_target AS db_table,
                CASE
                    WHEN LOWER(TABLE_LOG.file_ext) = 'sql' THEN TABLE_LOG.file_name
                    ELSE NULL
                END AS sql_file,
                CASE
                    WHEN LOWER(TABLE_LOG.file_ext) IN ('ts', 'cp', 'sqc') THEN TABLE_LOG.file_name
                    ELSE PROGRAM_LOG.file_name
                END AS program_file,
                CAST(
                    CASE
                    WHEN LOWER(TABLE_LOG.file_ext) IN ('ts', 'cp', 'sqc') THEN TABLE_LOG.id
                    ELSE PROGRAM_LOG.id
                    END AS CHAR
                ) AS program_log_id,
                SH_LOG.file_name AS scheduler_file
            FROM rsync_terastream_deps D3
            JOIN rsync_terastream_logs TABLE_LOG
              ON D3.log_id = TABLE_LOG.id
             AND D3.ref_type = 'table'
             AND TABLE_LOG.src_server = ?
             AND TABLE_LOG.tgt_server = ?
            LEFT JOIN com_code BIZ_CODE
              ON BIZ_CODE.parent_cd = 'bizDiv'
             AND BIZ_CODE.code_id = TABLE_LOG.biz_se_cd COLLATE utf8mb4_general_ci
             AND BIZ_CODE.del_yn = 'N'
            LEFT JOIN com_code DEPT_CODE
              ON DEPT_CODE.parent_cd = 'divCd'
             AND DEPT_CODE.code_id = BIZ_CODE.option_value1
             AND DEPT_CODE.del_yn = 'N'
            LEFT JOIN rsync_terastream_deps SQL_REF
              ON LOWER(TABLE_LOG.file_ext) = 'sql'
             AND SQL_REF.ref_target LIKE CONCAT('%', TABLE_LOG.file_name)
             AND SQL_REF.ref_type = 'sql'
            LEFT JOIN rsync_terastream_logs PROGRAM_LOG
              ON (
                    (LOWER(TABLE_LOG.file_ext) IN ('ts', 'cp', 'sqc') AND PROGRAM_LOG.id = TABLE_LOG.id)
                    OR (LOWER(TABLE_LOG.file_ext) = 'sql' AND PROGRAM_LOG.id = SQL_REF.log_id)
                 )
             AND LOWER(PROGRAM_LOG.file_ext) IN ('ts', 'cp', 'sqc')
             AND PROGRAM_LOG.src_server = ?
             AND PROGRAM_LOG.tgt_server = ?
             AND PROGRAM_LOG.biz_se_cd = TABLE_LOG.biz_se_cd
            LEFT JOIN rsync_terastream_deps SH_REF
              ON SH_REF.ref_type IN ('ts_call', 'c_call')
             AND ${dependencyMatchesFile('SH_REF.ref_target', 'SH_REF.ref_type', 'PROGRAM_LOG')}
            LEFT JOIN rsync_terastream_logs PROGRAM_CALLER
              ON PROGRAM_CALLER.id = SH_REF.log_id
             AND PROGRAM_CALLER.src_server = ?
             AND PROGRAM_CALLER.tgt_server = ?
             AND PROGRAM_CALLER.biz_se_cd = TABLE_LOG.biz_se_cd
             AND LOWER(PROGRAM_CALLER.file_ext) IN ('sh', 'ts')
            LEFT JOIN rsync_terastream_deps TS_SH_REF
              ON LOWER(PROGRAM_CALLER.file_ext) = 'ts'
             AND TS_SH_REF.ref_type = 'ts_call'
             AND ${dependencyMatchesFile('TS_SH_REF.ref_target', "'ts_call'", 'PROGRAM_CALLER')}
            LEFT JOIN rsync_terastream_logs SH_LOG
              ON SH_LOG.id = CASE
                    WHEN LOWER(PROGRAM_CALLER.file_ext) = 'sh' THEN PROGRAM_CALLER.id
                    ELSE TS_SH_REF.log_id
                 END
             AND LOWER(SH_LOG.file_ext) = 'sh'
             AND SH_LOG.src_server = ?
             AND SH_LOG.tgt_server = ?
             AND SH_LOG.biz_se_cd = TABLE_LOG.biz_se_cd
            WHERE (D3.ref_target LIKE CONCAT('%', ?, '%')
               OR TABLE_LOG.file_name LIKE CONCAT('%', ?, '%'))
              ${codeFilter.sql}
            ORDER BY SH_LOG.file_name, PROGRAM_LOG.file_name, TABLE_LOG.file_name
        `, [
            srcServer, tgtServer,
            srcServer, tgtServer,
            srcServer, tgtServer,
            srcServer, tgtServer,
            targetName, targetName, ...codeFilter.params
        ]);
        return rows;
    },

    findFilesByName: async ({ fileName = '', bizSeCd = '', deptSeCd = '' }) => {
        const codeFilter = businessCodeFilter('L.biz_se_cd', bizSeCd, deptSeCd);
        const fileNameFilter = fileName
            ? "AND LOWER(L.file_name) LIKE CONCAT('%', LOWER(?), '%')"
            : '';
        const params = fileName ? [fileName, ...codeFilter.params] : codeFilter.params;
        const rows = await mondb.query(`
            SELECT
                L.id AS log_id,
                L.biz_se_cd AS biz_se_cd,
                DEPT_CODE.code_nm AS dept_se_nm,
                L.file_name AS file_name,
                L.file_path AS file_path,
                L.file_ext AS file_ext,
                L.line_count AS line_count,
                L.file_size AS file_size,
                L.synced_at AS synced_at
            FROM rsync_terastream_logs L
            LEFT JOIN com_code BIZ_CODE
              ON BIZ_CODE.parent_cd = 'bizDiv'
             AND BIZ_CODE.code_id = L.biz_se_cd COLLATE utf8mb4_general_ci
             AND BIZ_CODE.del_yn = 'N'
            LEFT JOIN com_code DEPT_CODE
              ON DEPT_CODE.parent_cd = 'divCd'
             AND DEPT_CODE.code_id = BIZ_CODE.option_value1
             AND DEPT_CODE.del_yn = 'N'
            WHERE 1 = 1
              ${fileNameFilter}
              ${codeFilter.sql}
            ORDER BY L.file_name, L.file_path, L.id
        `, params);
        return rows;
    },

    findContentMatches: async ({ fileName, bizSeCd = '', deptSeCd = '', keyword, srcServer, tgtServer }) => {
        const codeFilter = businessCodeFilter('L.biz_se_cd', bizSeCd, deptSeCd);
        const rows = await mondb.query(`
            SELECT
                L.id AS log_id,
                L.biz_se_cd AS biz_se_cd,
                BIZ_CODE.code_nm AS biz_se_nm,
                DEPT_CODE.code_nm AS dept_se_nm,
                L.file_name AS file_name,
                L.file_path AS file_path,
                L.file_ext AS file_ext,
                L.src_server AS src_server,
                L.tgt_server AS tgt_server,
                L.line_count AS line_count,
                L.file_size AS file_size,
                L.synced_at AS synced_at,
                SUBSTRING(
                    L.file_content,
                    GREATEST(1, LOCATE(LOWER(?), LOWER(L.file_content)) - 200),
                    500
                ) AS content_preview
            FROM rsync_terastream_logs L
            LEFT JOIN com_code BIZ_CODE
              ON BIZ_CODE.parent_cd = 'bizDiv'
             AND BIZ_CODE.code_id = L.biz_se_cd COLLATE utf8mb4_general_ci
             AND BIZ_CODE.del_yn = 'N'
            LEFT JOIN com_code DEPT_CODE
              ON DEPT_CODE.parent_cd = 'divCd'
             AND DEPT_CODE.code_id = BIZ_CODE.option_value1
             AND DEPT_CODE.del_yn = 'N'
            WHERE L.src_server = ?
              AND L.tgt_server = ?
              AND LOWER(L.file_content) LIKE CONCAT('%', LOWER(?), '%')
              AND (? = '' OR LOWER(L.file_name) LIKE CONCAT('%', LOWER(?), '%'))
              ${codeFilter.sql}
            ORDER BY L.file_path, L.file_name
        `, [keyword, srcServer, tgtServer, keyword, fileName, fileName, ...codeFilter.params]);
        return rows;
    }
};

export default tdependencyTrace;
