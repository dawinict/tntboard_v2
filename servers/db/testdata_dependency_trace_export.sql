-- Test database only. Inserts 9,000 shell anchors, 9,000 called programs, and
-- three terminal references (table/input/output) per program.
-- Run this file in one MariaDB session, then export using:
--   business code: TAA
--   file name: CA_EXPORT_TEST_ROOT_
--   server pair: CA_EXPORT_TEST_SRC -> CA_EXPORT_TEST_TGT
-- Expected export: eighteen root batches and 36,000 rows:
--   depth 2: 9,000 shell-to-program references
--   depth 3: 27,000 program references (table, in_file, out_file)

SET @test_biz_se_cd = 'TAA';
SET @test_src_server = 'CA_EXPORT_TEST_SRC';
SET @test_tgt_server = 'CA_EXPORT_TEST_TGT';
SET @test_file_path = '/__CA_EXPORT_TEST_BULK_20261126__/';

DROP TEMPORARY TABLE IF EXISTS ca_export_test_seq;
CREATE TEMPORARY TABLE ca_export_test_seq (n INT PRIMARY KEY);
INSERT INTO ca_export_test_seq (n)
SELECT 1 + ones.n + tens.n * 10 + hundreds.n * 100 + thousands.n * 1000
  FROM (SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3
        UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
        UNION ALL SELECT 8 UNION ALL SELECT 9) ones
 CROSS JOIN (SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3
        UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
        UNION ALL SELECT 8 UNION ALL SELECT 9) tens
 CROSS JOIN (SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3
        UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
        UNION ALL SELECT 8 UNION ALL SELECT 9) hundreds
 CROSS JOIN (SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3
        UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
        UNION ALL SELECT 8) thousands
 WHERE 1 + ones.n + tens.n * 10 + hundreds.n * 100 + thousands.n * 1000 <= 9000;

START TRANSACTION;

DELETE D
  FROM rsync_terastream_deps D
  JOIN rsync_terastream_logs L ON L.id = D.log_id
 WHERE L.file_path = @test_file_path
   AND L.src_server = @test_src_server
   AND L.tgt_server = @test_tgt_server
   AND L.biz_se_cd = @test_biz_se_cd;

DELETE FROM rsync_terastream_logs
 WHERE file_path = @test_file_path
   AND src_server = @test_src_server
   AND tgt_server = @test_tgt_server
   AND biz_se_cd = @test_biz_se_cd;

INSERT INTO rsync_terastream_logs
    (src_server, tgt_server, biz_se_cd, file_path, file_name, file_ext,
     file_content, line_count, file_size, synced_at)
SELECT @test_src_server, @test_tgt_server, @test_biz_se_cd, @test_file_path,
       CONCAT('CA_EXPORT_TEST_ROOT_', LPAD(n, 4, '0'), '.sh'), 'sh',
       '# synthetic export test root', 1, 29, NOW()
  FROM ca_export_test_seq;

INSERT INTO rsync_terastream_logs
    (src_server, tgt_server, biz_se_cd, file_path, file_name, file_ext,
     file_content, line_count, file_size, synced_at)
SELECT @test_src_server, @test_tgt_server, @test_biz_se_cd, @test_file_path,
       CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(n, 4, '0'),
              CASE WHEN MOD(n, 2) = 1 THEN '.ts' ELSE '.cp' END),
       CASE WHEN MOD(n, 2) = 1 THEN 'ts' ELSE 'cp' END,
       '// synthetic export test program', 1, 35, NOW()
  FROM ca_export_test_seq;

INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, synced_at)
SELECT L.id,
       CASE WHEN MOD(S.n, 2) = 1
            THEN CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(S.n, 4, '0'), '.ts')
            ELSE CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(S.n, 4, '0'))
       END,
       CASE WHEN MOD(S.n, 2) = 1 THEN 'ts_call' ELSE 'c_call' END,
       NOW()
  FROM ca_export_test_seq S
  JOIN rsync_terastream_logs L
    ON L.file_path = @test_file_path
   AND L.file_name = CONCAT('CA_EXPORT_TEST_ROOT_', LPAD(S.n, 4, '0'), '.sh')
   AND L.src_server = @test_src_server
   AND L.tgt_server = @test_tgt_server
   AND L.biz_se_cd = @test_biz_se_cd;

INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, synced_at)
SELECT L.id,
       CONCAT('TB_CA_EXPORT_TEST_', LPAD(S.n, 4, '0')),
       'table', NOW()
  FROM ca_export_test_seq S
  JOIN rsync_terastream_logs L
    ON L.file_path = @test_file_path
   AND L.file_name = CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(S.n, 4, '0'),
                            CASE WHEN MOD(S.n, 2) = 1 THEN '.ts' ELSE '.cp' END)
   AND L.src_server = @test_src_server
   AND L.tgt_server = @test_tgt_server
   AND L.biz_se_cd = @test_biz_se_cd;

INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, synced_at)
SELECT L.id,
       CONCAT('CA_EXPORT_TEST_IN_', LPAD(S.n, 4, '0'), '.dat'),
       'in_file', NOW()
  FROM ca_export_test_seq S
  JOIN rsync_terastream_logs L
    ON L.file_path = @test_file_path
   AND L.file_name = CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(S.n, 4, '0'),
                            CASE WHEN MOD(S.n, 2) = 1 THEN '.ts' ELSE '.cp' END)
   AND L.src_server = @test_src_server
   AND L.tgt_server = @test_tgt_server
   AND L.biz_se_cd = @test_biz_se_cd;

INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, synced_at)
SELECT L.id,
       CONCAT('CA_EXPORT_TEST_OUT_', LPAD(S.n, 4, '0'), '.dat'),
       'out_file', NOW()
  FROM ca_export_test_seq S
  JOIN rsync_terastream_logs L
    ON L.file_path = @test_file_path
   AND L.file_name = CONCAT('CA_EXPORT_TEST_PROGRAM_', LPAD(S.n, 4, '0'),
                            CASE WHEN MOD(S.n, 2) = 1 THEN '.ts' ELSE '.cp' END)
   AND L.src_server = @test_src_server
   AND L.tgt_server = @test_tgt_server
   AND L.biz_se_cd = @test_biz_se_cd;

COMMIT;

SELECT
    SUM(file_ext = 'sh') AS root_shell_count,
    COUNT(*) AS synthetic_log_count
FROM rsync_terastream_logs
WHERE file_path = @test_file_path
  AND src_server = @test_src_server
  AND tgt_server = @test_tgt_server
  AND biz_se_cd = @test_biz_se_cd;

SELECT COUNT(*) AS synthetic_dependency_count
FROM rsync_terastream_deps D
JOIN rsync_terastream_logs L ON L.id = D.log_id
WHERE L.file_path = @test_file_path
  AND L.src_server = @test_src_server
  AND L.tgt_server = @test_tgt_server
  AND L.biz_se_cd = @test_biz_se_cd;

-- Cleanup after testing, if desired:
-- START TRANSACTION;
-- DELETE D FROM rsync_terastream_deps D
-- JOIN rsync_terastream_logs L ON L.id = D.log_id
-- WHERE L.file_path = '/__CA_EXPORT_TEST_BULK_20261126__/'
--   AND L.src_server = 'CA_EXPORT_TEST_SRC'
--   AND L.tgt_server = 'CA_EXPORT_TEST_TGT'
--   AND L.biz_se_cd = 'TAA';
-- DELETE FROM rsync_terastream_logs
-- WHERE file_path = '/__CA_EXPORT_TEST_BULK_20261126__/'
--   AND src_server = 'CA_EXPORT_TEST_SRC'
--   AND tgt_server = 'CA_EXPORT_TEST_TGT'
--   AND biz_se_cd = 'TAA';
-- COMMIT;
