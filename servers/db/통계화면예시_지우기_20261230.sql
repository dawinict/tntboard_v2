-- 통계화면예시_넣기_20261230.sql 로 넣은 예시 데이터만 지웁니다. 되돌릴 수 없습니다.
-- 다른 데이터는 건드리지 않습니다. 여러 번 실행해도 괜찮습니다.
-- 홈 파일 차트의 예시(dept_file_cnt)는 지우지 않습니다. 지우는 방법은 통계화면예시_홈차트_20261230.sql 맨 아래에 있습니다.

START TRANSACTION;

-- 1. 통합테스트: "통합 예시1", "통합 예시2"
DELETE FROM tperftest WHERE TID IN (900001, 900002);
DELETE FROM tperfcode WHERE TID IN (900001, 900002);

-- 2. 이행: "예시 리허설"
DELETE S FROM tmigscene S JOIN tmigcode C ON C.mid = S.mid WHERE C.`desc` = '예시 리허설';
DELETE FROM tmigcode WHERE `desc` = '예시 리허설';

-- 3. 소스 통계: 작업ID 가 smp_stat_ 로 시작하는 배치작업, 폴더가 /sample/stat 인 소스
DELETE FROM batch_job_dtl WHERE LEFT(jobID, 9) = 'smp_stat_';
DELETE FROM batch_job_mst WHERE LEFT(JOB_ID, 9) = 'smp_stat_';
DELETE D FROM rsync_terastream_deps D JOIN rsync_terastream_logs L ON L.id = D.log_id WHERE L.file_path = '/sample/stat';
DELETE FROM rsync_terastream_logs WHERE file_path = '/sample/stat';

COMMIT;
