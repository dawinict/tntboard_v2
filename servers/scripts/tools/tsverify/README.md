# Universal Multi-DB Data Verification Suite (tsverify v3.0)

ETL, DB 마이그레이션 및 이행 작업 후 이종(Multi) RDBMS간 테이블 **Row Count** 및 **주요 컬럼 SUM 값**을 자동으로 추출하여 교차 검증하고 중앙 Meta DB에 로그를 수집하는 유니버설 CLI 자동화 파이프라인 유틸리티입니다.

---

## 💡 주요 기능 (Key Features)

1. **자동 멀티 Job 순회 & 메모리 동적 주입 (Wrapper Architecture)**
   - config/jobs/ 내 모든 JSON 잡 정의 파일을 자동 탐색하여 연속 실행합니다.
   - DB 접속 정보 및 설정값은 임시 파일 없이 메모리(환경변수)로 즉시 주입되어 보안성과 속도를 최적화했습니다.
2. **Zero-Dependency 경량 파싱 Engine**
   - External CLI(jq) 및 Python 버전에 의존하지 않고 AWK 기반 순수 쉘 호환 파서로 Windows Git Bash 및 Linux/Unix 가상 환경에서 100% 호환 구동됩니다.
3. **Top 5 RDBMS 유니버설 지원 (DB_TYPE Dynamic Switching)**
   - **Sybase ASE, Oracle, PostgreSQL, MySQL/MariaDB, MSSQL** 5개 DB 방언(Dialect) 및 CLI 클라이언트를 동적으로 처리합니다.
4. **1-Scan Query Grouping (DB 부하 최적화)**
   - 동일 테이블에 검증 컬럼이 수십 개여도 **단 1회의 SELECT 쿼리로 병합 집계**하여 Target DB 부하를 최소화합니다.
5. **Idempotent Meta DB Auto Sync & Upsert**
   - 영업일자(ODATE) + 파일명 기반 잡 식별자(JOB_NAME) 조합으로 회차(EXEC_SEQ)를 자동 채번합니다.
   - MariaDB/MySQL ON DUPLICATE KEY UPDATE 구문을 적용하여 중복 데이터 재실행 시 덮어쓰기(Idempotency)를 보장합니다.

---

## 📁 디렉터리 구조 (Directory Structure)

tsverify/
├── bin/
│   ├── run_job.sh              # 멀티 Job 파이프라인 자동화 래퍼 스크립트
│   └── tsverify.sh             # 멀티 DB 쿼리 집계 코어 엔진 스크립트
├── config/
│   ├── tsverify.conf           # 중앙 Meta DB 접속 및 공통 기본 설정
│   ├── schema_init.sql         # 중앙 Meta DB 로깅 테이블 DDL (Slim PK 반영)
│   ├── target_crm.csv          # 검증 대상 스키마/테이블/컬럼 매핑 파일
│   └── jobs/
│       └── PAIR_CRM_01.json    # ASIS/TOBE 접속 정보 및 대상 CSV 정의 JSON
├── logs/
│   ├── insert_*.sql            # Meta DB 적재용 임시 SQL (처리 후 자동 정리)
│   ├── tsverify_result_*.csv   # [결과] 대사용 CSV 리포트
│   ├── tsverify_execution_*.log# [로그] 스크립트 실행 이력
│   └── tsverify_query_*.sql    # [증빙] 실제 전송된 SQL Payload
└── README.md                   # 통합 운용 매뉴얼

---

## ⚙️ 주요 설정 파일 안내

### 1. 중앙 Meta DB 설정 (config/tsverify.conf)
중앙 검증 로그 테이블(TB_VERIFY_RAW_LOG)이 존재하는 Meta DB 접속 정보를 설정합니다.

META_HOST="127.0.0.1"
META_PORT="3306"
META_USER="meta_admin"
META_PASS="MetaPass123!"
META_DB="meta_db"

### 2. Job 정의 파일 (config/jobs/PAIR_CRM_01.json)
JSON 파일명(JOB_NAME)이 고유 작업 식별자로 사용되며, ASIS/TOBE 접속 정보와 매핑 파일 경로를 지정합니다.

{
  "TARGET_CSV": "../config/target_crm.csv",
  "ASIS": {
    "DB_TYPE": 2,
    "HOST_IP": "192.168.10.10",
    "PORT": "1521",
    "USER": "crm_asis",
    "PASSWORD": "AsisPassword123!",
    "DB_NAME": "ORCL"
  },
  "TOBE": {
    "DB_TYPE": 4,
    "HOST_IP": "192.168.20.20",
    "PORT": "3306",
    "USER": "crm_tobe",
    "PASSWORD": "TobePassword123!",
    "DB_NAME": "crm_db"
  }
}

---

## 🗄️ Meta DB 테이블 구조 (TB_VERIFY_RAW_LOG)

대시보드 피벗(Pivot) 조회 성능 극대화 및 최소 슬림 PK 구조로 설계되었습니다.

CREATE TABLE IF NOT EXISTS TB_VERIFY_RAW_LOG (
    ODATE           VARCHAR(8)    NOT NULL COMMENT '검증 기준일자 (예: 20261012)',
    JOB_NAME        VARCHAR(100)  NOT NULL COMMENT 'JSON 잡 파일명 식별자 (예: PAIR_CRM_01)',
    EXEC_SEQ        INT           NOT NULL COMMENT '실행 순번 (1, 2, 3...)',
    SERVER_TYPE     VARCHAR(10)   NOT NULL COMMENT '서버 구분 (ASIS / TOBE)',
    TABLE_NAME      VARCHAR(100)  NOT NULL COMMENT '검증 대상 테이블명',
    COLUMN_NAME     VARCHAR(100)  NOT NULL COMMENT '검증 대상 컬럼명 (ROW_COUNT 또는 실제 컬럼명)',
    METRIC_VALUE    VARCHAR(100)           COMMENT '집계 수치 (건수 또는 합계금액)',
    VERIFY_STATUS   VARCHAR(500)           COMMENT '검증 상태 (SUCCESS 또는 DB 에러 메시지)',
    REG_DT          DATETIME      DEFAULT CURRENT_TIMESTAMP COMMENT '로그 등록 일시',
    
    PRIMARY KEY (ODATE, JOB_NAME, EXEC_SEQ, SERVER_TYPE, TABLE_NAME, COLUMN_NAME)
) COMMENT = '멀티 DB 이행 검증 로우 데이터 수집 테이블';

---

## 🚀 사용법 (Usage)

### 1. 파이프라인 실행

# 기본 실행 (오늘 날짜 YYYYMMDD 기준 전체 Job 자동 순회)
$ ./bin/run_job.sh

# 특정 기준일자(ODATE) 지정 실행
$ ./bin/run_job.sh 20261012

### 2. 단독 코어 엔진 실행 (개발/테스트용)

$ export DB_TYPE=4 MY_HOST="127.0.0.1" MY_PORT="3306" MY_USER="root" MY_PASS="pass" MY_DB="test"
$ ./bin/tsverify.sh ./config/target_crm.csv

---

## 📊 대시보드 피벗(Pivot) 대사 쿼리 예시

수집된 로우 데이터를 바탕으로 AS-IS vs TO-BE 결과를 가로 1행으로 피벗 비교하는 쿼리입니다.

SELECT 
    TABLE_NAME,
    COLUMN_NAME,
    MAX(CASE WHEN SERVER_TYPE = 'ASIS' THEN METRIC_VALUE END) AS ASIS_VAL,
    MAX(CASE WHEN SERVER_TYPE = 'TOBE' THEN METRIC_VALUE END) AS TOBE_VAL,
    MAX(CASE WHEN SERVER_TYPE = 'ASIS' THEN VERIFY_STATUS END) AS ASIS_STATUS,
    MAX(CASE WHEN SERVER_TYPE = 'TOBE' THEN VERIFY_STATUS END) AS TOBE_STATUS,
    CASE 
        WHEN MAX(CASE WHEN SERVER_TYPE = 'ASIS' THEN METRIC_VALUE END) = 
             MAX(CASE WHEN SERVER_TYPE = 'TOBE' THEN METRIC_VALUE END) THEN 'MATCH'
        ELSE 'MISMATCH'
    END AS MATCH_YN
FROM TB_VERIFY_RAW_LOG
WHERE ODATE = '20261012'
  AND JOB_NAME = 'PAIR_CRM_01'
  AND EXEC_SEQ = (
      SELECT MAX(EXEC_SEQ) 
      FROM TB_VERIFY_RAW_LOG 
      WHERE ODATE = '20261012' AND JOB_NAME = 'PAIR_CRM_01'
  )
GROUP BY TABLE_NAME, COLUMN_NAME;

---

## 💡 운용 팁 (Operation Tips)

1. **DB CLI 환경변수(PATH)**
   - 실행 서버 환경에 Target DB 접근용 CLI 프로그램(mysql, psql, sqlplus, isql, sqlcmd)이 PATH에 등록되어 있어야 합니다.
2. **Cron / Jenkins 스케줄링**
   - 배치 등록 시 ./bin/run_job.sh $(date +%Y%m%d) 명령어로 크론탭(Crontab)에 등록하여 일일 자동 검증 파이프라인으로 구성할 수 있습니다.