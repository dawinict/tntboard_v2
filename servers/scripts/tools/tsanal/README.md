# TeraStream 배치 영향도 분석 툴킷 (tsanal Suite)

TeraStream 배치 프로그램(`.ts`) 및 연관 SQL 파일(`.sql`)을 전수 분석하여 데이터베이스 테이블 영향도 매핑, 위험 구문 탐색, 소스 코드 족보 추적, DML 오버플로우 대상 컬럼 매핑을 수행하는 쉘 스크립트 기반 경량 분석 솔루션입니다.

Linux/Unix 서버 환경뿐만 아니라 Windows Git Bash(MSYS2) 환경에서도 별도 외부 라이브러리 설치 없이 기본 내장 POSIX 유틸리티(`bash`, `grep`, `awk`, `sed`)만으로 구동됩니다.

---

## 1. 디렉터리 구조

```text
tsanal/
├── bin/
│   ├── tsanal.sh       # 테라스트림 배치 프로그램 명세 및 테이블 추출기
│   ├── tsscan.sh       # 소스 라인 단위 위험 키워드/패턴 고속 검색기
│   ├── tstrace.sh      # 특정 테이블/키워드 대상 단건 역추적기
│   ├── tsmatrix.sh     # 전체 시스템 테이블 ↔ 프로그램 종합 매트릭스 파이프라인
│   ├── overflowAnal.sh # tsscan 결과 기반 DML 타겟 테이블/컬럼 역추적기
│   └── overflowAnal.awk# SQL 블록 역추적 및 SELECT 컬럼 순번·변환 타입 추출 엔진
├── config/
│   ├── tsanal.conf     # tsanal 설정 (메타 추출 정규식, 딥스캔 여부 등)
│   ├── tsscan.conf     # tsscan 기본 설정
│   ├── tsmatrix.conf   # tsmatrix 설정 (테이블 명명 규칙 정규식 등)
│   ├── tstrace.conf    # tstrace 기본 설정
│   └── overflowAnal.conf # overflowAnal 설정 (분석 키워드, 대체 소스 경로 등)
├── logs/               # 실행 로그 및 결과 CSV/DAT 리포트 저장소
└── README.md
```

---

## 2. 주요 모듈 및 기능

### ① tsanal (`bin/tsanal.sh`)
* **목적**: `.ts` 배치 프로그램 내 주석 메타정보(프로그램명, 설명, 주기 등)와 사용 테이블 목록 추출
* **특징**: 
  * 인라인 쿼리뿐만 아니라 `DEEP_SCAN_SQL_IF_MISSING="Y"` 설정을 통해 하위 `.sql` 파일까지 탐색하여 테이블 수집
  * 콘솔 테이블 직접 출력 모드(`-c`) 지원

### ② tsscan (`bin/tsscan.sh`)
* **목적**: 전수 소스 파일 내 위험 키워드(`TRUNCATE`, `DELETE`, `CAST`, `CONVERT` 등) 및 특정 함수 탐색
* **특징**: 파일별 행 번호(Line No)와 실제 소스 라인을 캡처하여 감사/이행 리포트 생성

### ③ tstrace (`bin/tstrace.sh`)
* **목적**: 특정 테이블 또는 키워드 하나를 지정하여 상위 호출 프로그램을 역추적
* **특징**: 
  * `.ts` 직접 참조(`DIRECT_TS_MATCH`) 및 `.sql` 간접 참조(`INDIRECT_SQL_MATCH`) 구분
  * 하나의 공통 SQL을 여러 배치가 참조하는 1:N 구조 자동 식별

### ④ tsmatrix (`bin/tsmatrix.sh`)
* **목적**: 시스템 내 모든 테이블과 프로그램 간의 전수 영향도 매트릭스 파이프라인 구축
* **특징**:
  * **DIRECT_TS_MATCH**: `.ts` 내 인라인 직접 쿼리 매핑
  * **INDIRECT_SQL_MATCH**: `.sql`을 경유한 상위 `.ts` 족보 매핑 (다중 호출 시 `||` 결합)
  * **ORPHAN_SQL_MATCH**: 어떤 `.ts` 배치에서도 호출하지 않는 고아/미사용 SQL(Dead Code) 자동 식별
  * 실시간 진행률 프로그래스 바(Progress Bar) UI 제공

### ⑤ overflowAnal (`bin/overflowAnal.sh` + `bin/overflowAnal.awk`)
* **목적**: `tsscan` 결과(CSV)를 입력받아 `CAST`/`CONVERT` 등 형변환 구문이 실제 어떤 DML(`INSERT ... SELECT`, `SELECT ... INTO`, `UPDATE`)의 대상 테이블 및 컬럼(또는 `SELECT` 순번)으로 흘러가는지 역추적
* **특징**:
  * 기존 `tsscan` 본체는 수정하지 않고 후처리 파이프라인으로 동작
  * `WHERE`/서브쿼리 등 단순 조건(`CONDITION_ONLY`)이나 단순 조회(`SELECT_ONLY`)를 구분하여 점검 노이즈 축소
  * 함수 괄호 `()` 및 `CASE ... END` 중첩 깊이를 고려해 최상위 쉼표 기준 `SELECT` 순번 및 `CAST` 지정 타입(`CHAR(05)` 등) 추출
  * 원본 경로가 없는 환경(로컬 PC 등)을 위한 대체 소스 경로(`FALLBACK_SRC_DIR` / `-s`) 탐색 지원

---

## 3. 설정 가이드 (`config/`)

사이트별 테이블 명명 규칙(Naming Convention) 및 분석 옵션은 설정 파일에서 수정합니다.

### `config/tsmatrix.conf`
```bash
# 기본 탐색 디렉터리
DEFAULT_TARGET_DIR="/ettapp"

# 테이블명 추출 정규식 (사이트 규칙에 맞게 변경)
# 예: T + (T 또는 E) + 업무 3자리 + 숫자 3자리 = 총 8자리
TABLE_PREFIX_PATTERN="T[TE][A-Z0-9]{3}[0-9]{3}"

# 업무 코드가 4자리이거나 9~10자리인 경우 예시:
# TABLE_PREFIX_PATTERN="T[TE][A-Z0-9]{7,8}"
```

### `config/tsanal.conf`
```bash
# 하위 .sql 딥스캔 옵션 (Y: .ts에 테이블이 없을 경우 연결된 .sql 내부까지 분석)
DEEP_SCAN_SQL_IF_MISSING="Y"

# 프로그램 메타정보 추출 키워드 정규식
META_KW_PGM_NAME="Program Name|프로그램명|프로그램 ID"
META_KW_PGM_DESC="Description|프로그램 설명|설명"
```

### `config/overflowAnal.conf`
```bash
# 2차 심층 분석(테이블/컬럼 매핑)을 수행할 대상 키워드
ANALYZE_KEYWORDS="CAST|CONVERT"

# 단순 조회/조건절(비DML) 항목 출력 여부 (Y: 모두 출력 / N: 적재·수정 연관 항목 중심 출력)
INCLUDE_NON_DML="Y"

# 원본 소스(.ts/.sql) 대체 탐색 디렉터리
FALLBACK_SRC_DIR="./"

# CSV 구분자 및 출력 확장자 (DRM 우회 시 dat, txt 등 지정 가능)
CSV_DELIMITER=","
outputFileExtnd="csv"
```

---

## 4. 실행 방법 및 사용 예시

모든 명령어는 `tsanal` 루트 디렉터리에서 실행합니다.

### 1) 프로그램 명세 및 테이블 추출 (`tsanal`)
```bash
# 기본 실행 (프로그래스 바 진행)
./bin/tsanal.sh /path/to/target_dir

# 콘솔 화면 출력 모드 (-c)
./bin/tsanal.sh -c /path/to/target_dir
```

### 2) 위험 키워드 / 함수 스캔 (`tsscan`)
```bash
# TRUNCATE 또는 DELETE 구문 탐색
./bin/tsscan.sh -k "TRUNCATE|DELETE" /path/to/target_dir

# 특정 프로시저/함수 호출 탐색
./bin/tsscan.sh -k "SP_BATCH_INIT" /path/to/target_dir
```

### 3) 단건 테이블 역추적 (`tstrace`)
```bash
# 특정 테이블명을 사용하는 프로그램 역추적
./bin/tstrace.sh -k "TEACC001" /path/to/target_dir
```

### 4) 종합 영향도 매트릭스 리포트 생성 (`tsmatrix`)
```bash
./bin/tsmatrix.sh /path/to/target_dir
```

### 5) DML 오버플로우 대상 테이블/컬럼 매핑 (`overflowAnal`)
```bash
# logs/ 내 가장 최근 tsscan_result_* 파일을 자동 선택하여 분석
./bin/overflowAnal.sh

# 특정 tsscan 결과 CSV 지정 및 대상 키워드/대체 소스 경로 오버라이드
./bin/overflowAnal.sh -k "CAST|CONVERT" -s /path/to/src_root ./logs/tsscan_result_YYYYMMDD_HHMMSS.csv
```

---

## 5. 결과 리포트 규격 (`logs/`)

모든 결과 파일은 Excel 호환성을 위해 **BOM이 포함된 UTF-8 CSV**(또는 설정된 확장자) 형식으로 저장됩니다.

### 종합 매트릭스 리포트 (`tsmatrix_result_*.csv`)
| 컬럼명 | 설명 | 예시 |
| :--- | :--- | :--- |
| **TABLE_NAME** | 추출된 데이터베이스 테이블명 | `TEACC001` |
| **TS_PROGRAM_PATH** | 상위 호출 테라스트림 프로그램 경로 (1:N 참조 시 `\|\|` 결합) | `/ettapp/job/TS_ACCT_MTH.ts` |
| **MATCH_TYPE** | 매칭 유형 (`DIRECT_TS_MATCH`, `INDIRECT_SQL_MATCH`, `ORPHAN_SQL_MATCH`) | `INDIRECT_SQL_MATCH` |
| **MATCHED_SQL_PATH** | 테이블이 정의된 물리 SQL 파일 경로 (직접 참조 시 `-`) | `/ettapp/sql/MTH_INS.sql` |

### 위험 키워드 스캔 리포트 (`tsscan_result_*.csv`)
| 컬럼명 | 설명 | 예시 |
| :--- | :--- | :--- |
| **JOB_NAME** | 파일명 기반 식별자 | `OLD_LOG` |
| **FILE_PATH** | 소스 파일 전체 경로 | `/ettapp/dead/OLD_LOG.sql` |
| **LINE_NO** | 키워드가 검출된 소스 라인 번호 | `1` |
| **ASIS_SOURCE_CODE** | 검출된 소스 코드 원문 | `DELETE FROM TTLOG005 WHERE LOG_DT < ...` |
| **TOBE_GUIDE** | 조치 가이드라인 슬롯 | - |

### DML 오버플로우 대상 분석 리포트 (`overflowAnal_result_*.csv`)
| 컬럼명 | 설명 | 예시 |
| :--- | :--- | :--- |
| **JOB_NAME** | 파일명 기반 식별자 | `TSP-TEST01_20062` |
| **FILE_PATH** | 소스 파일 경로 | `/c/testSrc/sampleTest/test.ts` |
| **LINE_NO** | 키워드 검출 라인 번호 | `12` |
| **DML_TYPE** | 구문 유형 (`INSERT_SELECT`, `SELECT_INTO`, `UPDATE`, `CONDITION_ONLY`, `SELECT_ONLY` 등) | `INSERT_SELECT` |
| **TARGET_TABLE** | 적재/수정 대상 테이블명 | `#temp_acct` |
| **TARGET_COLUMN** | 명시된 대상 컬럼명 (컬럼 미명시 시 `N번째 컬럼`, 비적재 시 안내 문구) | `전문일련키` |
| **SELECT_ORDER** | `SELECT` 절 내 표현식 순번 | `3번째` |
| **CAST_TYPE** | 추출된 형변환 타입/길이 | `CHAR(05)` |
| **ASIS_SOURCE_CODE** | 검출된 소스 코드 원문 | `a.계좌번호 \|\| CAST(a.전문처리일련번호 AS CHAR(05)),` |
| **DICT_CHECK_NOTE** | 딕셔너리/길이 대조 메모용 슬롯 | - |

---

## 6. 환경 호환성 및 참고사항

* **개행 문자(CRLF) 처리**: Windows 환경에서 작성된 소스의 Carriage Return(`\r`)으로 인한 문자열 잘림 및 파싱 오류를 방지하도록 전 파이프라인에 `tr -d '\r'` 정제 로직이 적용되어 있습니다.
* **성능 최적화**: 1만 개 이상의 소스 파일 분석 시에도 시스템 부하를 최소화하도록 파이프라인별 임시 파일 버퍼링, 파일 단위 묶음 처리, C 기반 고속 AWK 연산을 수행합니다.
