#!/usr/bin/env bash
# ==============================================================================
# 파일명 : load_rsync_hist.sh
# 목적   : rsync 실행 후 생성된 로그 파일을 파싱하여 MariaDB의 이관 이력 테이블
#          (마스터: trns_hist_mst / 디테일: trns_hist_dtl)에 적재합니다.
#
# [사전 조건]
#   1. 동일 경로에 common.sh 및 config/config.conf(DB 접속 정보)가 존재해야 합니다.
#   2. trns_hist_dtl 테이블에 As-Is 메타 컬럼 3개(asis_crt_dt, asis_file_sz,
#      asis_rcd_cnt)가 미리 추가(ALTER TABLE)되어 있어야 합니다.
#   3. 실행 권한 부여 필요: chmod +x load_rsync_hist.sh
#
# [연계 실행 예시]
#   - 기본 실행 (오늘 날짜 자동 적용):
#     ./load_rsync_hist.sh I01 TAA /logs/rsync_20261211_130000.log
#   - 특정 날짜 지정 및 디버그 모드(-d):
#     ./load_rsync_hist.sh -d I01 TAA /logs/rsync_20261210_230000.log 20261210
# ==============================================================================

# 스크립트 안전 실행 옵션:
# -E : 함수/서브쉘 내부에서도 ERR 트랩 상속
# -e : 명령어 실패(종료코드 != 0) 시 즉시 스크립트 중단
# -u : 선언되지 않은 변수 사용 시 에러 발생
# -o pipefail : 파이프(|)로 연결된 명령 중 하나라도 실패하면 전체 실패 처리
set -Eeuo pipefail

# 현재 스크립트가 위치한 절대 경로를 구하고, 공통 유틸리티(common.sh) 로드
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

# 도움말 출력 함수
usage() {
    cat <<'USAGE'
사용법:
  load_rsync_hist.sh [-d] <trns_se> <biz_se_cd> <rsync_log_file> [trns_dt]

필수 인자:
  trns_se         이관구분코드 (예: I01 - 파일이관)
  biz_se_cd       업무구분코드 (예: TAA - ADW A-SOR)
  rsync_log_file  rsync가 생성한 로그 파일 경로
                  - 기대 포맷: 상태|경로|수정시간|크기[|레코드수]
                  - 데이터 예: >f+++++++++|u2l_data/batch/output/dw_customer.dat|2026/10/02-23:10:00|10485760|150000
                  - 참고: 5번째 컬럼(레코드수)이 없어도 NULL로 정상 적재됩니다.

선택 인자:
  trns_dt         이관일자 (YYYYMMDD 8자리). 생략 시 스크립트 실행일(오늘)이 자동 입력됩니다.

옵션:
  -d              디버그 모드. 종료 후 임시 디렉터리 및 생성된 SQL 파일을 삭제하지 않고 보존합니다.
  -h              도움말 출력 후 종료
USAGE
}

# ------------------------------------------------------------------------------
# [초기화 1] 실행 옵션(-d, -h) 파싱
# ------------------------------------------------------------------------------
CA_DEBUG=0
while getopts "dh" opt; do
    case "$opt" in
        d) CA_DEBUG=1 ;;
        h) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done
# 처리 완료된 옵션 인자를 제거하여 $1, $2...가 순수 위치 인자를 가리키도록 이동
shift $((OPTIND - 1))

# 인자 개수 검증 (최소 3개, 최대 4개)
if (( $# < 3 || $# > 4 )); then
    usage >&2
    exit 2
fi

# ------------------------------------------------------------------------------
# [초기화 2] 공통 설정 로드, 로깅 시작 및 에러 트랩 등록 (common.sh 함수 활용)
# ------------------------------------------------------------------------------
ca_load_config                                      # config/config.conf에서 DB 접속정보 로드
ca_init_logging                                     # logs/code-analysis_YYYYMMDD.log 기록 시작
trap 'ca_unexpected_error "$?" "$LINENO"' ERR       # 예기치 않은 에러 발생 시 라인번호와 함께 로그 기록
ca_info "rsync 이관 이력 적재 시작: script=${0##*/}, pid=$$ (디버그: ${CA_DEBUG})"

# 위치 인자 변수 할당
TRNS_SE="$1"                                        # 이관구분코드 (예: I01)
BIZ_SE_CD="$2"                                      # 업무구분코드 (예: TAA)
RSYNC_LOG_FILE="$3"                                 # 원본 rsync 로그 파일 경로
TRNS_DT="${4:-$(date +%Y%m%d)}"                     # 이관일자 (미입력 시 오늘 날짜 YYYYMMDD)

# 입력값 유효성 검증
if [[ ! -f "$RSYNC_LOG_FILE" ]]; then
    ca_error "rsync 로그 파일을 찾을 수 없습니다: ${RSYNC_LOG_FILE}"
    exit 1
fi

if [[ ! "$TRNS_DT" =~ ^[0-9]{8}$ ]]; then
    ca_error "이관일자(trns_dt)는 YYYYMMDD 8자리 숫자 형식이어야 합니다: ${TRNS_DT}"
    exit 1
fi

# ------------------------------------------------------------------------------
# [초기화 3] DB 클라이언트 탐색 및 접속 설정 준비
# ------------------------------------------------------------------------------
ca_find_db_client                                   # mariadb 또는 mysql 클라이언트 실행파일 자동 탐색
ca_prepare_temp                                     # /tmp 하위에 작업용 임시 디렉터리(CA_TEMP_DIR) 생성
trap ca_cleanup EXIT                                # 스크립트 정상/비정상 종료 시 임시 디렉터리 자동 정리
ca_prepare_database                                 # 임시 client.cnf 생성 (비밀번호 노출 방지)

# ------------------------------------------------------------------------------
# [STEP 1] 원본 로그에서 유효한 파일 전송 라인만 필터링
#   - rsync --out-format="%i|%f|%M|%l" 기준:
#     * '>f...' : 로컬 -> 원격으로 파일 전송 완료
#     * '<f...' : 원격 -> 로컬로 파일 수신 완료
#     * 'cd...' : 디렉터리 생성 (적재 대상에서 제외됨)
#   - Windows 개행문자(\r)가 섞여 있을 경우를 대비해 gsub로 제거
# ------------------------------------------------------------------------------
VALID_LIST="${CA_TEMP_DIR}/valid_rsync_lines.dat"
awk -F'|' '{
    gsub(/\r$/, "", $0)
    if ($1 ~ /^[<>]f/ && $2 != "") print $0
}' "$RSYNC_LOG_FILE" > "$VALID_LIST"

TOTAL_FILES=$(wc -l < "$VALID_LIST" | tr -d '[:space:]')
if (( TOTAL_FILES == 0 )); then
    ca_warn "적재할 유효 전송 파일 라인(>f, <f)이 없습니다. 작업을 종료합니다: ${RSYNC_LOG_FILE}"
    exit 0
fi

# SQL 인젝션 및 한글/특수문자 깨짐 방지를 위해 Base64 기반 UTF-8 SQL 리터럴로 변환
DT_SQL="$(ca_sql_text "$TRNS_DT")"
SE_SQL="$(ca_sql_text "$TRNS_SE")"
BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"

# ------------------------------------------------------------------------------
# [STEP 2] 이관회차(trns_deg) 자동 채번
#   - 동일 이관일자(trns_dt) + 동일 이관구분(trns_se)의 최대 회차 + 1 조회
#   - 해당 일자/구분의 최초 적재일 경우 1 반환
# ------------------------------------------------------------------------------
DEG_QUERY="SELECT IFNULL(MAX(trns_deg), 0) + 1 FROM trns_hist_mst WHERE trns_dt = ${DT_SQL} AND trns_se = ${SE_SQL};"
TRNS_DEG=$(ca_db --batch --skip-column-names --raw -e "$DEG_QUERY" | tr -d '[:space:]')

if [[ -z "$TRNS_DEG" || ! "$TRNS_DEG" =~ ^[0-9]+$ ]]; then
    ca_error "이관회차(trns_deg) 채번에 실패했습니다. DB 연결 및 테이블 권한을 확인하세요."
    exit 1
fi

ca_info "적재 대상 확정: trns_dt=${TRNS_DT}, trns_se=${TRNS_SE}, trns_deg=${TRNS_DEG}, biz_se_cd=${BIZ_SE_CD}, 원본로그=${RSYNC_LOG_FILE}, 총 ${TOTAL_FILES}건"

# DB에 일괄 실행할 SQL 파일 경로 지정 (정상 완료 시 common.sh가 logs/backup으로 이동)
LOG_DIR="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
CA_SQL_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${TRNS_DT}_${TRNS_DEG}_${0##*/}.sql"

# ------------------------------------------------------------------------------
# [STEP 3] 마스터 테이블(trns_hist_mst) INSERT 구문 작성
#   - 기존 마스터 테이블 DDL 그대로 사용 (reg_dt는 DB 기본값 current_timestamp 자동 입력)
# ------------------------------------------------------------------------------
cat > "$CA_SQL_FILE" <<SQL
START TRANSACTION;
INSERT INTO trns_hist_mst (
    trns_dt, trns_se, trns_deg, biz_se_cd, code_reg_yn
) VALUES (
    ${DT_SQL}, ${SE_SQL}, ${TRNS_DEG}, ${BIZ_SQL}, 'N'
);
SQL

# ------------------------------------------------------------------------------
# [STEP 4] 디테일 테이블(trns_hist_dtl) 파싱 및 INSERT 구문 생성
#   - 파이프(|) 구분자로 5개 필드 읽기:
#     status(전송상태), rel_path(파일경로), mtime(수정시간), file_size(크기), rcd_cnt(레코드수)
#   - 성능 최적화 및 트랜잭션 부하 방지를 위해 2,000건 단위로 분할 커밋 수행
# ------------------------------------------------------------------------------
SEQ=0
SQL_CHUNK_COUNT=0
START_TIME=$(date +%s)

while IFS='|' read -r status rel_path mtime file_size rcd_cnt; do
    ((SEQ += 1))

    # 1) 상대 경로에서 파일명(file_nm), 디렉터리 경로(file_path), 확장자(file_ext) 분리
    file_nm="$(basename -- "$rel_path")"
    file_path="$(dirname -- "$rel_path")"
    [[ "$file_path" == "." ]] && file_path="/"      # 하위 폴더 없이 파일명만 있는 경우 '/' 처리

    if [[ "$file_nm" == *.* ]]; then
        file_ext="${file_nm##*.}"                   # 마지막 '.' 뒤의 문자열 추출
        file_ext="${file_ext,,}"                    # 확장자 소문자 통일
    else
        file_ext=""                                 # 확장자가 없는 파일 처리
    fi

    # 2) DB 컬럼 최대 길이 초과 에러 방지를 위한 문자열 절단
    #    (trns_hist_dtl 정의: file_path 500자, file_nm 255자, file_ext 20자)
    file_path="${file_path:0:500}"
    file_nm="${file_nm:0:255}"
    file_ext="${file_ext:0:20}"

    path_sql="$(ca_sql_text "$file_path")"
    nm_sql="$(ca_sql_text "$file_nm")"
    ext_sql="$(ca_sql_text "$file_ext")"

    # 3) As-Is 수정시간(asis_crt_dt) 포맷 변환
    #    rsync %M 포맷('YYYY/MM/DD-HH:MM:SS') -> MariaDB datetime 포맷('YYYY-MM-DD HH:MM:SS')
    if [[ "$mtime" =~ ^[0-9]{4}/[0-9]{2}/[0-9]{2}-[0-9]{2}:[0-9]{2}:[0-9]{2}$ ]]; then
        date_part="${mtime%-*}"                     # '-' 앞부분 (YYYY/MM/DD)
        time_part="${mtime#*-}"                     # '-' 뒷부분 (HH:MM:SS)
        crt_dt_sql="'${date_part//\//-} ${time_part}'"
    else
        crt_dt_sql="NULL"                           # 포맷이 맞지 않거나 비어 있으면 NULL 처리
    fi

    # 4) As-Is 파일크기(asis_file_sz) 숫자 검증 (공백 제거 후 순수 숫자일 때만 입력)
    file_size="${file_size//[[:space:]]/}"
    if [[ "$file_size" =~ ^[0-9]+$ ]]; then
        sz_sql="$file_size"
    else
        sz_sql="NULL"
    fi

    # 5) As-Is 레코드수(asis_rcd_cnt) 숫자 검증 (로그에 5번째 컬럼이 없으면 자동 NULL 처리)
    rcd_cnt="${rcd_cnt//[[:space:]]/}"
    if [[ "$rcd_cnt" =~ ^[0-9]+$ ]]; then
        rcd_sql="$rcd_cnt"
    else
        rcd_sql="NULL"
    fi

    # 6) 디테일 테이블 INSERT 문 추가 (전송 성공 로그 기준이므로 trns_cmpt_yn = 'Y' 고정)
    printf "INSERT INTO trns_hist_dtl (trns_dt, trns_se, trns_deg, seq, file_path, file_nm, file_ext, trns_cmpt_yn, asis_crt_dt, asis_file_sz, asis_rcd_cnt) VALUES (%s, %s, %d, %d, %s, %s, %s, 'Y', %s, %s, %s);\n" \
        "$DT_SQL" "$SE_SQL" "$TRNS_DEG" "$SEQ" "$path_sql" "$nm_sql" "$ext_sql" "$crt_dt_sql" "$sz_sql" "$rcd_sql" >> "$CA_SQL_FILE"

    ((SQL_CHUNK_COUNT += 1))

    # 7) 2,000건마다 중간 COMMIT 및 DB 반영 실행
    if (( SQL_CHUNK_COUNT >= 2000 )); then
        printf 'COMMIT;\n' >> "$CA_SQL_FILE"
        ca_execute_sql_file "$CA_SQL_FILE" "KEEP_STATE" || exit 1
        printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
        SQL_CHUNK_COUNT=0
    fi

    # 8) 터미널 진행률 표시 (100건마다 또는 마지막 건에서 갱신)
    if (( SEQ % 100 == 0 || SEQ == TOTAL_FILES )); then
        NOW=$(date +%s)
        ELAPSED=$((NOW - START_TIME)); (( ELAPSED == 0 )) && ELAPSED=1
        PERCENT=$(( SEQ * 100 / TOTAL_FILES ))
        printf '\r[진행률: %3d%%] (%d/%d)' "$PERCENT" "$SEQ" "$TOTAL_FILES"
    fi
done < "$VALID_LIST"
printf '\n'

# ------------------------------------------------------------------------------
# [STEP 5] 2,000건 미만으로 남은 잔여 데이터 최종 커밋 및 SQL 파일 정리
#   - ca_execute_sql_file 실행 성공 시:
#     * 일반 모드 : 실행된 SQL 파일을 logs/backup/ 으로 자동 이동(백업)
#     * 디버그(-d): SQL 파일을 삭제/이동하지 않고 그대로 유지
# ------------------------------------------------------------------------------
if (( SQL_CHUNK_COUNT > 0 )); then
    printf 'COMMIT;\n' >> "$CA_SQL_FILE"
    ca_execute_sql_file "$CA_SQL_FILE" "DELETE_STATE" || exit 1
else
    rm -f "$CA_SQL_FILE"
fi

ca_info "rsync 이관 이력 적재 완료: ${TRNS_DT} / ${TRNS_SE} / ${TRNS_DEG}회차 (총 ${SEQ}건)"