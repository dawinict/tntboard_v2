<!--
==============================================================================
Project Name  : Hardcoded Text Scanner & Replacer (hscan)
Created Date  : 2026-09-08
Author        : [정원영 with gemini]
Version       : 1.2.0
Description   : 레거시 소스 코드 내 하드코딩 데이터 고속 탐지 및 안전 치환 CLI 도구
==============================================================================
-->

# Hardcoded Text Scanner & Replacer (`hscan`)

레거시 소스 코드 내에 산재된 하드코딩 데이터(IP, Port, 절대경로, 패스워드 등)를 정규식 기반으로 고속 탐지하고, 원본을 훼손하지 않으면서 안전하게 일괄 치환(Replace)하기 위한 하이브리드 CLI 자동화 도구입니다.

## 📌 주요 특징
* **안전한 치환 방식**: 원본 소스를 직접 수정하지 않고, 디렉터리 구조를 타깃 폴더에 그대로 복제하여 수정본을 생성합니다. (원본 100% 보존)
* **하이브리드 워크플로우**: 기계의 고속 스캔(`scan`)과 작업자의 육안 검증(Eye-check)을 분리하여 오탐(False Positive)으로 인한 장애를 원천 차단합니다.
* **충돌 방지 치환 엔진**: 단순 글자 위치(Index) 기반 치환이 아닌 값(Value) 기반의 `sub` 매칭 및 사전 존재 검증(`index`) 방식을 채택하여 라인 변형 시에도 안전 스킵 처리합니다.
* **유연한 예외 처리**: 확장자 필터링, 바이너리 파일 스킵, 지정된 정규식 패턴 룰셋 기반 탐지를 지원합니다.
* **공통 로거 및 에러 매트릭스 연동**: `ksh2bash` 표준 공통 로거(`common_logger.sh`)와 연동하여 동적 디버그 제어(`-d`) 및 전역 예외 처리(HALT/CONTINUE)를 수행합니다.

---

## 📂 디렉터리 구조
hardcode_scanner/
├── README.md                   # 메인 안내 문서
├── README_RULE_GUIDE.md        # 오탐 방지 표준 및 룰셋 작성 가이드 문서
├── bin/
│   ├── common_logger.sh        # 공통 로거 및 전역 에러 핸들러
│   ├── hscan.sh                # CLI 메인 래퍼 스크립트
│   ├── 01_scan_hardcode.sh     # 1단계: 스캔 엔진
│   └── 02_replace_hardcode.sh  # 2단계: 치환 엔진
├── config/
│   └── hardcode_scan.conf      # 기본 경로, 로그 레벨, 확장자 필터 설정
├── rules/
│   └── hardcode_patterns.rules # 하드코딩 탐지 단일 정규식 룰셋
├── logs/                       # 스캔 리포트 및 실행 로그 적재
├── test_sample/                # 원본 소스 디렉터리 (예시)
└── converted_src/              # 치환 완료된 결과물 디렉터리 (예시)

---

## ⚙️ 환경 설정 가이드 (`config/hardcode_scan.conf`)

자주 사용하는 기본 경로와 타깃 확장자를 설정할 수 있습니다. CLI 실행 시 경로 인자를 주지 않으면 이 값을 최우선으로 사용합니다.

SRC_DIR="./test_sample"       # 스캔 대상 원본 경로
TRG_DIR="./converted_src"     # 치환된 파일이 저장될 경로
LOG_LEVEL=INFO                # 기본 로그 레벨 (DEBUG, INFO, WARN, ERROR)
TARGET_EXTS="sh ksh conf properties txt xml json env" # 검사할 파일 확장자

---

## 📝 룰셋 규격 (`rules/hardcode_patterns.rules`) 및 리포트 포맷

### 1. 룰셋 포맷 규격
* 구분자: 파이프(`|`) 기호 사용
* 포맷: `패턴ID|정규식패턴|설명`

PAT01|(^|[^0-9\.])192\.168\.[0-9]{1,3}\.[0-9]{1,3}([^0-9\.]|$)|IP 주소 하드코딩 탐지
PORT_01|:(1521\|3306\|5432\|6379\|8080\|8443\|9000)([^0-9]|$) | 주요 서비스 포트 하드코딩

> ⚠️ 주의: 엔진이 `|` 기호로 컬럼을 구분하므로, 정규식 내부의 OR 연산자는 반드시 `\|`로 이스케이프 처리해야 합니다.

### 2. 스캔 리포트 데이터 포맷
스캔 결과 리포트(`logs/hardcode_scan_report_*.txt`)는 멀티바이트 및 구문 충돌을 방지하기 위해 `<|>` 특수 구분자를 사용합니다.
* 포맷: `파일경로<|>라인번호<|>패턴ID<|>검출문자열<|>전체소스라인<|>치환문자열`

---

## 💻 CLI 명령어 및 옵션

기본 문법: `./bin/hscan.sh <scan|repl> [src_dir] [trg_dir] [-d]`

* scan (또는 s) : 1단계 하드코딩 탐지 스캔 실행
* repl (또는 r) : 2단계 최신 리포트 기반 텍스트 치환 실행
* [src_dir]     : 스캔/치환 대상 원본 디렉터리 (미입력 시 Config 적용)
* [trg_dir]     : 치환 결과물이 저장될 타깃 디렉터리 (미입력 시 Config 적용)
* -d            : 상세 디버그 로그 출력 모드 활성화 (ksh2bash 표준)

사용 예시:
$ ./bin/hscan.sh scan                                # 기본 설정으로 스캔
$ ./bin/hscan.sh scan ./test_sample -d               # 디버그 모드로 스캔 실행
$ ./bin/hscan.sh repl ./test_sample ./converted_src  # 기본 치환 실행
$ ./bin/hscan.sh repl ./test_sample ./converted_src -d # 디버그 상세 추적 치환

---

## 🚀 표준 작업 워크플로우 (SOP)

작업은 반드시 **스캔 ➔ 검증 ➔ 치환 ➔ 테스트** 4단계로 진행합니다.

### Step 1. 탐지 (Scan)
대상 디렉터리를 스캔하여 하드코딩 의심 내역을 추출합니다.
$ ./bin/hscan.sh scan
* 결과물: `logs/hardcode_scan_report_YYYYMMDD_HHMMSS.txt` 생성

### Step 2. 엑셀 연동 검증 및 매핑 (Review & Map)
스캔 리포트의 수많은 항목을 엑셀 매핑 템플릿(`하드코딩처리문서관리엑셀.xls`)을 통해 안전하고 신속하게 검증·치환 매핑합니다.

1. **RAW 붙여넣기 (`01_RAW_INPUT`)**: 
   * 스캔 리포트(`hardcode_scan_report_*.txt`) 전체 내용을 복사하여 1번 시트에 붙여넣습니다.
2. **치환 마스터 정의 (`04_CHANGE_FROM_TO`)**: 
   * A열(검출문자열)과 B열(치환문자열)에 치환할 대상을 입력합니다. (`02_MAPPING_WORK` 시트의 F열에 자동 반영)
3. **최종 리포트 반영 (`03_FINAL_OUTPUT`)**: 
   * 수식으로 자동 재조합된 3번 시트 내용 전체를 복사하여, 기존 스캔 리포트 텍스트 파일에 **덮어쓰기 저장**합니다.

> 💡 **자동 스킵 로직**: 4번 시트에 등록되지 않아 변경데이터(6번째 필드)가 비어있는 항목은 치환 실행 시 **100% 안전하게 건너뜁니다(SKIP).**

### Step 3. 치환 (Replace)
작업자가 수정한 최신 리포트를 읽어들여 타깃 디렉터리에 수정본을 생성합니다.
$ ./bin/hscan.sh repl

### Step 4. 검수 (Verify)
생성된 타깃 디렉터리의 코드를 실제 환경에 배포하여 빌드 및 단위 테스트를 수행합니다.

---

## 🔍 원본 파일 무결성 확인 (안전성 검증)
`hscan.sh`는 원본 파일(`SRC_DIR`)을 절대 수정하지 않습니다. 이를 검증하려면 스캔/치환 실행 후 아래 명령어로 파일 변경 여부를 확인할 수 있습니다.

$ find ./test_sample -type f -exec md5sum {} + > /tmp/before.txt
$ ./bin/hscan.sh scan
$./bin/hscan.sh repl ./test_sample ./converted_src$ find ./test_sample -type f -exec md5sum {} + > /tmp/after.txt
$ diff -u /tmp/before.txt /tmp/after.txt   # (결과가 없으면 1바이트도 수정되지 않음)