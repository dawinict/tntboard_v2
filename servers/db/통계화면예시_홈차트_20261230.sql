-- 홈의 "IN 파일 이관 결과", "OUT FILE 검증 결과" 차트가 비어 있는 DB 에서만 쓰는 예시 숫자입니다. 실제 값이 아닙니다.
-- 가장 최근 차수에 숫자가 이미 있으면 아무것도 넣지 않습니다. 여러 번 실행해도 괜찮습니다.
-- 먼저 필요한 것: 부서별파일건수_20261230.sql, 부서별파일건수_차수추가_20261230.sql 로 만든 dept_file_cnt 표 (DID 칸 포함)
SET @latestDid = (SELECT did FROM tdatacode ORDER BY wdate DESC, did DESC LIMIT 1);

INSERT INTO dept_file_cnt (DID, DEPT_NM, IN_TARGET_CNT, IN_DONE_CNT, OUT_TARGET_CNT, OUT_MISMATCH_CNT, SAMPLE_YN)
SELECT @latestDid, S.dept_name, S.in_target, S.in_done, S.out_target, S.out_mismatch, 'Y'
  FROM (
    SELECT 'ADW' AS dept_name, 120 AS in_target, 110 AS in_done, 100 AS out_target, 10 AS out_mismatch
    UNION ALL SELECT '경영정보', 70, 70, 60, 0
    UNION ALL SELECT '여신정보', 90, 80, 80, 15
  ) S
 WHERE @latestDid IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dept_file_cnt WHERE DID = @latestDid);

-- 예시 숫자만 지우는 방법 (되돌릴 수 없음)
-- DELETE FROM dept_file_cnt WHERE SAMPLE_YN = 'Y';
