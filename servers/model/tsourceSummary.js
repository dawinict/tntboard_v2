// 소스 통계 화면의 조회문. 한 조회에서 한 가지만 셉니다.
//   여러 결과를 합치고 보관하는 일은 sourceSummary.js 가 합니다.
import mondb from '../db/dbconn.js';
import { createSourceSummary } from './sourceSummary.js';

// ===== 설정 =====
const COUNT_LIMIT_SECONDS = 120; // 세는 조회가 이 시간을 넘으면 멈춤 (DB 에서 끝없이 돌지 않게)

export const tsourceSummary = {
    /** 화면에 한 줄씩 나오는 업무코드 */
    findBusinessCodes: () => mondb.query(`
        SELECT
            BIZ.code_id AS biz_se_cd,
            BIZ.code_nm AS biz_se_nm,
            DEPT.code_nm AS dept_se_nm
        FROM com_code BIZ
        LEFT JOIN com_code DEPT
          ON DEPT.parent_cd = 'divCd'
         AND DEPT.code_id = BIZ.option_value1
         AND DEPT.use_yn = 'Y'
         AND DEPT.del_yn = 'N'
        WHERE BIZ.parent_cd = 'bizDiv'
          AND BIZ.use_yn = 'Y'
          AND BIZ.del_yn = 'N'
        ORDER BY DEPT.code_nm, BIZ.code_nm, BIZ.code_id
    `),

    /** JAS 건수 */
    findBatchCounts: () => mondb.query(`
        SELECT biz_se_cd, COUNT(*) AS row_count
        FROM batch_job_mst
        GROUP BY biz_se_cd
    `),

    /** 확장자별 소스 건수 */
    findSourceCounts: (businessCodes) => mondb.query(`
        SET STATEMENT max_statement_time = ${COUNT_LIMIT_SECONDS} FOR
        SELECT biz_se_cd, file_ext, COUNT(*) AS row_count
        FROM rsync_terastream_logs
        WHERE biz_se_cd IN (${businessCodes.map(() => '?').join(', ')})
        GROUP BY biz_se_cd, file_ext
    `, businessCodes),

    /** 입력(in_file)·출력(out_file) 파일 건수. 입력이면서 출력인 파일은 양쪽에 다 셈. 긴 파일 이름 대신 짧은 MD5 값으로 중복을 빼야 훨씬 빠름 (대소문자는 지금처럼 구분됨) */
    findFileCounts: (businessCodes) => mondb.query(`
        SET STATEMENT max_statement_time = ${COUNT_LIMIT_SECONDS} FOR
        SELECT L.biz_se_cd, D.ref_type, COUNT(DISTINCT UNHEX(MD5(D.ref_target))) AS row_count
        FROM rsync_terastream_logs L
        JOIN rsync_terastream_deps D ON D.log_id = L.id
        WHERE L.biz_se_cd IN (${businessCodes.map(() => '?').join(', ')})
          AND D.ref_type IN ('in_file', 'out_file')
          AND D.ref_target <> ''
        GROUP BY L.biz_se_cd, D.ref_type
    `, businessCodes),

    /** 소스 데이터가 바뀌었는지 알아보는 값. 표를 읽지 않아 바로 끝남 */
    findChangeMark: async () => {
        const updateTimes = await mondb.query(`
            SELECT table_name, update_time
            FROM information_schema.tables
            WHERE table_schema = DATABASE()
              AND table_name IN ('rsync_terastream_logs', 'rsync_terastream_deps')
            ORDER BY table_name
        `);
        const lastIds = await mondb.query(`
            SELECT
                (SELECT MAX(id) FROM rsync_terastream_logs) AS last_log_id,
                (SELECT MAX(dep_id) FROM rsync_terastream_deps) AS last_dep_id
        `);
        return JSON.stringify([updateTimes, lastIds]);
    }
};

export const findSourceSummary = createSourceSummary(tsourceSummary);

/** 서버를 켤 때 미리 세어 둡니다. 실패해도 서버는 켜지고, 화면을 열 때 다시 셉니다. */
export async function prepareSourceSummary() {
    try {
        await findSourceSummary();
        console.log('소스 통계 준비 완료');
    } catch (error) {
        console.error('소스 통계를 미리 세지 못했습니다. 화면을 열 때 다시 셉니다:', error.message);
    }
}
