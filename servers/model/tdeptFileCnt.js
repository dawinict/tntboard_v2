import mondb from '../db/dbconn.js';

// 부서별 IN/OUT 파일 건수(dept_file_cnt). 홈의 차트 2개와 이관결과 화면이 함께 씀
const tdeptFileCnt = {
    /** 한 차수의 부서별 건수. did 는 tdatacode 의 차수 번호 */
    findByDid: async (did) => mondb.query(`
        SELECT DEPT_NM                           AS deptName
             , IN_TARGET_CNT                     AS inTargetCount
             , IN_DONE_CNT                       AS inDoneCount
             , OUT_TARGET_CNT                    AS outTargetCount
             , OUT_TARGET_CNT - OUT_MISMATCH_CNT AS outMatchCount
             , OUT_MISMATCH_CNT                  AS outMismatchCount
             , SAMPLE_YN                         AS sampleYn
          FROM dept_file_cnt
         WHERE DID = ?
         ORDER BY DEPT_NM
    `, [did]),

    /** 가장 최근 차수의 부서별 건수. 이관결과 화면의 맨 위 차수와 같은 순서로 고름 */
    findLatest: async () => {
        const latestRounds = await mondb.query('SELECT did FROM tdatacode ORDER BY wdate DESC, did DESC LIMIT 1');
        if (latestRounds.length === 0) return [];
        return tdeptFileCnt.findByDid(latestRounds[0].did);
    },
};

export default tdeptFileCnt;
