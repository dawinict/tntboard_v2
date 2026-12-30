-- 그래프·통계 화면의 모양을 보려고 넣는 예시 데이터입니다. 모두 지어낸 값이고 실제 결과가 아닙니다.
-- 지울 때는 통계화면예시_지우기_20261230.sql 을 실행합니다.
--
-- 넣는 곳
--   1. 통합테스트 : "통합 예시1", "통합 예시2" 차수
--   2. 이행       : "예시 리허설" 차수
--   3. 소스 통계  : JAS 가 하나도 없는 업무코드의 배치작업과 이력, 소스가 5개보다 적은 업무코드의 소스
-- 이미 있는 데이터는 고치거나 지우지 않습니다. 여러 번 실행해도 한 번만 들어갑니다.
-- 예시 차수의 날짜는 실제 차수보다 앞으로 잡습니다. 홈과 각 화면이 처음 보여 주는 실제 결과를 가리지 않으려는 것입니다.
-- 처음부터 끝까지 한 번에 실행하세요. (MariaDB 10.3 이상)

START TRANSACTION;

-- 1부터 24까지의 번호. 아래에서 예시 줄을 여러 개 만들 때 씁니다.
CREATE OR REPLACE TEMPORARY TABLE sample_number AS
WITH RECURSIVE numbers AS (
  SELECT 1 AS n
  UNION ALL
  SELECT n + 1 FROM numbers WHERE n < 24
)
SELECT n FROM numbers;


-- ===== 1. 통합테스트 =====
-- 번호를 900001 부터 쓰는 이유: 실제 차수를 4, 5번으로 등록할 때 예시와 겹치지 않게 하려고
SET @firstTestDate = COALESCE(
  (SELECT MIN(lastDt) FROM tperfcode WHERE gb <> '3' AND TID < 900001),
  (SELECT MIN(lastDt) FROM tperfcode WHERE TID < 900001),
  CURDATE()
);

INSERT INTO tperfcode (TID, SEQ, TNAME, gb, startDt, lastDt, asisDt)
SELECT 900001, 0, '통합 예시1', '1', @firstTestDate - INTERVAL 17 DAY, @firstTestDate - INTERVAL 14 DAY, @firstTestDate - INTERVAL 30 DAY
 WHERE NOT EXISTS (SELECT 1 FROM tperfcode WHERE TID = 900001);

INSERT INTO tperfcode (TID, SEQ, TNAME, gb, startDt, lastDt, asisDt)
SELECT 900002, 0, '통합 예시2', '1', @firstTestDate - INTERVAL 10 DAY, @firstTestDate - INTERVAL 7 DAY, @firstTestDate - INTERVAL 30 DAY
 WHERE NOT EXISTS (SELECT 1 FROM tperfcode WHERE TID = 900002);

-- 테스트 대상(tsid)에 순서 번호를 붙입니다. 이 번호로 성공·실패·미수행을 나눕니다.
CREATE OR REPLACE TEMPORARY TABLE sample_service AS
SELECT SID
     , ROW_NUMBER() OVER (ORDER BY SID)                    AS service_no
     , 1 + MOD(ROW_NUMBER() OVER (ORDER BY SID) * 37, 80) / 10 AS asis_seconds
  FROM tsid;

-- 예시1: 미수행과 실패가 많은 초기 결과. 결과를 넣지 않은 대상이 "미수행"으로 보입니다.
INSERT INTO tperftest (TID, SID, TSTIME, STIME, ETIME, SFLAG, SVCTIME, STIME_ASIS, ETIME_ASIS, SVCTIME_ASIS)
SELECT C.TID, S.SID, C.lastDt, C.lastDt + INTERVAL 9 HOUR, C.lastDt + INTERVAL 9 HOUR + INTERVAL S.asis_seconds SECOND
     , IF(MOD(S.service_no, 7) = 3, 1, 0), S.asis_seconds * 1.1
     , C.asisDt + INTERVAL 9 HOUR, C.asisDt + INTERVAL 9 HOUR + INTERVAL S.asis_seconds SECOND, S.asis_seconds
  FROM tperfcode C
  JOIN sample_service S
 WHERE C.TID = 900001
   AND MOD(S.service_no, 5) <> 1
   AND NOT EXISTS (SELECT 1 FROM tperftest WHERE TID = 900001);

-- 예시2: 미수행과 실패가 줄어든 결과
INSERT INTO tperftest (TID, SID, TSTIME, STIME, ETIME, SFLAG, SVCTIME, STIME_ASIS, ETIME_ASIS, SVCTIME_ASIS)
SELECT C.TID, S.SID, C.lastDt, C.lastDt + INTERVAL 9 HOUR, C.lastDt + INTERVAL 9 HOUR + INTERVAL S.asis_seconds SECOND
     , IF(MOD(S.service_no, 14) = 3, 1, 0), S.asis_seconds * 0.8
     , C.asisDt + INTERVAL 9 HOUR, C.asisDt + INTERVAL 9 HOUR + INTERVAL S.asis_seconds SECOND, S.asis_seconds
  FROM tperfcode C
  JOIN sample_service S
 WHERE C.TID = 900002
   AND MOD(S.service_no, 10) <> 1
   AND NOT EXISTS (SELECT 1 FROM tperftest WHERE TID = 900002);


-- ===== 2. 이행 =====
-- 가장 최근 실제 리허설보다 7일 앞으로 잡아 "과거이력"에 나오게 합니다.
INSERT INTO tmigcode (`desc`, mgb, startDt, endDt, scenario)
SELECT '예시 리허설', 1
     , COALESCE(MAX(startDt), CURDATE()) - INTERVAL 7 DAY
     , COALESCE(MAX(startDt), CURDATE()) - INTERVAL 6 DAY
     , (SELECT COUNT(*) * 24 FROM tmigsgrp WHERE `show` = 0)
  FROM tmigcode
 WHERE mgb = 1
HAVING NOT EXISTS (SELECT 1 FROM tmigcode WHERE `desc` = '예시 리허설');

SET @sampleMid = (SELECT mid FROM tmigcode WHERE `desc` = '예시 리허설');
SET @sampleStart = (SELECT startDt FROM tmigcode WHERE mid = @sampleMid);

-- 시나리오 그룹마다 24건. 앞 그룹일수록 많이 끝난 모양으로 만듭니다.
-- job_status: 0 계획, 1 진행중, 2 완료, 3 지연
CREATE OR REPLACE TEMPORARY TABLE sample_scenario AS
SELECT G.scgrp, G.group_no, N.n
     , CASE
         WHEN G.group_no = 1 AND N.n = 7   THEN 3
         WHEN G.group_no = 1               THEN 2
         WHEN G.group_no = 2 AND N.n <= 16 THEN 2
         WHEN G.group_no = 2 AND N.n <= 18 THEN 3
         WHEN G.group_no = 2 AND N.n <= 21 THEN 1
         WHEN G.group_no = 3 AND N.n <= 7  THEN 2
         WHEN G.group_no = 3 AND N.n = 8   THEN 3
         WHEN G.group_no = 3 AND N.n <= 12 THEN 1
         WHEN G.group_no = 4 AND N.n <= 2  THEN 1
         ELSE 0
       END AS job_status
     , @sampleStart + INTERVAL (G.group_no * 6) HOUR + INTERVAL (N.n * 10) MINUTE AS plan_start
     , 20 + MOD(N.n * 7, 40) AS plan_minutes
  FROM (SELECT scgrp, ROW_NUMBER() OVER (ORDER BY scgrp) AS group_no FROM tmigsgrp WHERE `show` = 0) G
  JOIN sample_number N;

-- 실제 시작은 계획과 같게, 지연된 작업만 30분 늦게 끝난 것으로 넣습니다.
INSERT INTO tmigscene
  (mid, apid, scno, scgrp, `desc`, worknm, planStdt, planEndt, ActStdt, ActEndt, esttime, acttime, wstat, siUsr, smUsr, pserver)
SELECT @sampleMid
     , (SELECT MIN(APID) FROM tapid)
     , CONCAT('SMP-', S.group_no, '-', LPAD(S.n, 2, '0'))
     , S.scgrp
     , CONCAT('예시 작업 ', S.n)
     , '화면 확인용 예시 작업'
     , S.plan_start
     , S.plan_start + INTERVAL S.plan_minutes MINUTE
     , IF(S.job_status > 0, S.plan_start, NULL)
     , CASE S.job_status
         WHEN 2 THEN S.plan_start + INTERVAL S.plan_minutes MINUTE
         WHEN 3 THEN S.plan_start + INTERVAL (S.plan_minutes + 30) MINUTE
       END
     , S.plan_minutes
     , CASE S.job_status WHEN 2 THEN S.plan_minutes WHEN 3 THEN S.plan_minutes + 30 ELSE 0 END
     , S.job_status
     , '예시담당1', '예시담당2', 'SAMPLE_SERVER'
  FROM sample_scenario S
 WHERE NOT EXISTS (SELECT 1 FROM tmigscene WHERE mid = @sampleMid);


-- ===== 3. 소스 통계 (배치작업목록, 배치작업이력에도 나옵니다) =====
-- 업무코드마다 지금 몇 건이 있는지 셉니다. 이미 있으면 넣지 않으려는 것입니다.
-- 배치작업이 수백만 건인 DB 도 있어서, 업무코드마다 따로 세지 않고 한 번에 셉니다.
CREATE OR REPLACE TEMPORARY TABLE sample_job_count AS
SELECT biz_se_cd, COUNT(*) AS job_count
  FROM batch_job_mst
 GROUP BY biz_se_cd;

CREATE OR REPLACE TEMPORARY TABLE sample_business AS
SELECT B.code_id AS biz_se_cd
     , B.option_value1 AS div_cd
     , ROW_NUMBER() OVER (ORDER BY B.code_id) AS biz_no
     , COALESCE(J.job_count, 0) AS job_count
     , (SELECT COUNT(*) FROM rsync_terastream_logs L WHERE L.biz_se_cd = B.code_id) AS source_count
  FROM com_code B
  LEFT JOIN sample_job_count J ON J.biz_se_cd = B.code_id
 WHERE B.parent_cd = 'bizDiv'
   AND B.use_yn = 'Y'
   AND B.del_yn = 'N';

-- 배치작업: 업무코드마다 5~12건
INSERT INTO batch_job_mst
  (JOB_ID, JOB_NAME, div_cd, biz_se_cd, IN_DATA_FILE_info, OUT_DATA_FILE_info, BATCH_EXEC_FILE, SOURCE_NAME, IMPORTANT_YN)
SELECT CONCAT('smp_stat_', LOWER(B.biz_se_cd), '_', LPAD(N.n, 2, '0'), '.sh')
     , CONCAT('[예시] ', B.biz_se_cd, ' 배치작업 ', N.n)
     , B.div_cd
     , B.biz_se_cd
     , CONCAT('/sample/stat/', B.biz_se_cd, '/in_', N.n, '.dat')
     , CONCAT('/sample/stat/', B.biz_se_cd, '/out_', N.n, '.dat')
     , CONCAT('smp_stat_', LOWER(B.biz_se_cd), '_', LPAD(N.n, 2, '0'), '.sh')
     , CONCAT('smp_stat_', LOWER(B.biz_se_cd), '_', LPAD(N.n, 2, '0'), '.sh')
     , IF(MOD(N.n, 4) = 0, 'Y', 'N')
  FROM sample_business B
  JOIN sample_number N ON N.n <= 5 + MOD(B.biz_no * 3, 8)
 WHERE B.job_count = 0;

-- 배치작업이력: 예시 작업마다 3회차
INSERT INTO batch_job_dtl (jobID, seq, IN_DATA_FILE, OUT_DATA_FILE, BATCH_START, BATCH_END, VERIFI_RSLT)
SELECT M.JOB_ID, N.n, M.IN_DATA_FILE_info, M.OUT_DATA_FILE_info
     , '2026-12-20 01:00:00' + INTERVAL N.n DAY + INTERVAL MOD(CRC32(M.JOB_ID), 180) MINUTE
     , '2026-12-20 01:00:00' + INTERVAL N.n DAY + INTERVAL (MOD(CRC32(M.JOB_ID), 180) + 5 + N.n * 4) MINUTE
     , IF(MOD(CRC32(M.JOB_ID) + N.n, 6) = 0, '[예시] 건수 불일치', '[예시] 정상')
  FROM batch_job_mst M
  JOIN sample_number N ON N.n <= 3
 WHERE LEFT(M.JOB_ID, 9) = 'smp_stat_'
   AND NOT EXISTS (SELECT 1 FROM batch_job_dtl D WHERE D.jobID = M.JOB_ID);

-- 소스: 업무코드마다 16~23건. 10건 중 sh 6, ts 2, cp 1, sqc 1 정도로 섞습니다.
CREATE OR REPLACE TEMPORARY TABLE sample_source AS
SELECT B.biz_se_cd
     , CONCAT('smp_stat_src_', LOWER(B.biz_se_cd), '_', LPAD(N.n, 2, '0')) AS base_name
     , CASE
         WHEN MOD(N.n, 10) IN (4, 8) THEN 'ts'
         WHEN MOD(N.n, 10) = 7       THEN 'cp'
         WHEN MOD(N.n, 10) = 9       THEN 'sqc'
         ELSE 'sh'
       END AS file_ext
     , '[예시] 화면 확인용으로 만든 소스입니다. 실제 소스가 아닙니다.' AS file_content
  FROM sample_business B
  JOIN sample_number N ON N.n <= 16 + MOD(B.biz_no * 3, 8)
 WHERE B.source_count < 5;

INSERT INTO rsync_terastream_logs
  (src_server, tgt_server, file_path, file_name, file_ext, file_content, line_count, file_size, synced_at, biz_se_cd)
SELECT 'SAMPLE_SRC', 'SAMPLE_TGT', '/sample/stat', CONCAT(base_name, '.', file_ext), file_ext
     , file_content, 1, LENGTH(file_content), NOW(), biz_se_cd
  FROM sample_source;

-- 소스마다 입력 파일 1개와 출력 파일 2개
INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, match_key, synced_at)
SELECT L.id
     , CONCAT('/sample/stat/', L.file_name, IF(N.n = 1, '.in', CONCAT('.out', N.n - 1)))
     , IF(N.n = 1, 'in_file', 'out_file')
     , CONCAT('/sample/stat/', L.file_name, IF(N.n = 1, '.in', CONCAT('.out', N.n - 1)))
     , L.synced_at
  FROM rsync_terastream_logs L
  JOIN sample_number N ON N.n <= 3
 WHERE L.file_path = '/sample/stat'
   AND NOT EXISTS (SELECT 1 FROM rsync_terastream_deps D WHERE D.log_id = L.id);

COMMIT;

-- 들어간 건수 확인
SELECT '통합테스트 결과' AS item, COUNT(*) AS row_count FROM tperftest WHERE TID IN (900001, 900002)
UNION ALL SELECT '이행 시나리오', COUNT(*) FROM tmigscene WHERE mid = @sampleMid
UNION ALL SELECT '배치작업', COUNT(*) FROM batch_job_mst WHERE LEFT(JOB_ID, 9) = 'smp_stat_'
UNION ALL SELECT '배치작업이력', COUNT(*) FROM batch_job_dtl WHERE LEFT(jobID, 9) = 'smp_stat_'
UNION ALL SELECT '소스', COUNT(*) FROM rsync_terastream_logs WHERE file_path = '/sample/stat';
