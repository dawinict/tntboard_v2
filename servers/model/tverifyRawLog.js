import mondb from '../db/dbconn.js';

const tverifyRawLog = {
    /**
     * 로그에서 화면 왼쪽에 표시할 고유 작업 실행 목록을 가져옵니다.
     */
    findExecutions: async () => {
        const rows = await mondb.query(`
            SELECT DISTINCT ODATE AS odate
                 , JOB_NAME AS jobName
                 , EXEC_SEQ AS execSeq
            FROM tb_verify_raw_log
            WHERE ODATE IS NOT NULL
              AND JOB_NAME IS NOT NULL AND JOB_NAME <> ''
              AND EXEC_SEQ IS NOT NULL
            ORDER BY ODATE DESC, JOB_NAME, EXEC_SEQ DESC
        `);
        return rows;
    },

    /**
     * 조회 조건의 작업명 목록을 로그 테이블에서 중복 없이 가져옵니다.
     */
    findJobNames: async () => {
        const rows = await mondb.query(`
            SELECT DISTINCT JOB_NAME AS jobName
            FROM tb_verify_raw_log
            WHERE JOB_NAME IS NOT NULL AND JOB_NAME <> ''
            ORDER BY JOB_NAME
        `);
        return rows;
    },

    /**
     * 선택한 작업 일자, 작업명, 실행 차수에 해당하는 검증 로그를 가져옵니다.
     */
    findLogs: async ({ odate, jobName, execSeq, bizSeCd = '', deptSeCd = '' }) => {
        const codeFilter = bizSeCd
            ? 'AND VERIFY_LOG.BIZ_SE_CD = ?'
            : deptSeCd
                ? `AND VERIFY_LOG.BIZ_SE_CD IN (
                    SELECT CODE.code_id
                    FROM com_code CODE
                    WHERE CODE.parent_cd = 'bizDiv'
                      AND CODE.option_value1 = ?
                      AND CODE.use_yn = 'Y'
                      AND CODE.del_yn = 'N'
                )`
                : '';
        const codeFilterParams = bizSeCd ? [bizSeCd] : deptSeCd ? [deptSeCd] : [];
        const rows = await mondb.query(`
            SELECT ODATE AS odate
                 , JOB_NAME AS jobName
                 , EXEC_SEQ AS execSeq
                 , SERVER_TYPE AS serverType
                 , BIZ_SE_CD AS bizSeCd
                 , BIZ_CODE.code_nm AS bizSeNm
                 , DEPT_CODE.code_nm AS deptSeNm
                 , TABLE_NAME AS tableName
                 , COLUMN_NAME AS columnName
                 , METRIC_VALUE AS metricValue
                 , VERIFY_STATUS AS verifyStatus
            FROM tb_verify_raw_log VERIFY_LOG
            LEFT JOIN com_code BIZ_CODE
              ON BIZ_CODE.parent_cd = 'bizDiv'
             AND BIZ_CODE.code_id = VERIFY_LOG.BIZ_SE_CD COLLATE utf8mb4_general_ci
             AND BIZ_CODE.del_yn = 'N'
            LEFT JOIN com_code DEPT_CODE
              ON DEPT_CODE.parent_cd = 'divCd'
             AND DEPT_CODE.code_id = BIZ_CODE.option_value1
             AND DEPT_CODE.del_yn = 'N'
            WHERE VERIFY_LOG.ODATE = ?
              AND VERIFY_LOG.JOB_NAME = ?
              AND VERIFY_LOG.EXEC_SEQ = ?
              ${codeFilter}
            ORDER BY VERIFY_LOG.TABLE_NAME, VERIFY_LOG.COLUMN_NAME, VERIFY_LOG.SERVER_TYPE
        `, [odate, jobName, execSeq, ...codeFilterParams]);
        return rows;
    }
};

export default tverifyRawLog;
