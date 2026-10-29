#!/usr/bin/env bash

# 기능 1: 지정된 서버 조합, 업무, 경로의 소스 파일을 logs 테이블에 교체 적재한다.
set -Eeuo pipefail

# 두 기능이 공통으로 사용하는 DB 설정과 클라이언트 자동 탐색을 불러온다.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

# 잘못된 인자 개수로 실행되는 일을 막고, 네 번째 DB 클라이언트 경로 인자는 받지 않는다.
usage() {
    cat <<'USAGE'
사용법:
  collect_sources.sh <src_server> <tgt_server> <biz_se_cd> <work_file_path>

필수 인자:
  src_server     원천 서버 식별자
  tgt_server     대상 서버 식별자
  biz_se_cd      업무 코드
  work_file_path 수집할 소스 디렉터리

DB 접속은 환경변수 또는 config/config.conf 설정을 사용합니다.
USAGE
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    usage
    exit 0
fi
if (( $# != 4 )); then
    usage >&2
    exit 2
fi

# 설정을 읽은 직후 로그를 켜서 입력 검증과 DB 인증 실패도 파일에 남긴다.
ca_load_config
ca_init_logging
trap 'ca_unexpected_error "$?" "$LINENO"' ERR
ca_info "소스 수집 시작: script=${0##*/}, pid=$$"

# 인자들은 SQL에 직접 합치지 않고 Base64 SQL 표현식으로 저장한다.
SRC_SERVER="$1"
TGT_SERVER="$2"
BIZ_SE_CD="$3"
REQUESTED_PATH="$4"
for value in "$SRC_SERVER" "$TGT_SERVER" "$BIZ_SE_CD"; do
    if [[ -z "$value" || "$value" == *$'\n'* || "$value" == *$'\r'* ]]; then
        ca_error "서버 및 업무 코드 인자는 비어 있거나 줄바꿈을 포함할 수 없습니다."
        exit 2
    fi
    if (( ${#value} > 50 )); then
        ca_error "서버 및 업무 코드 인자는 50자 이내여야 합니다."
        exit 2
    fi
done
if [[ -z "$REQUESTED_PATH" || "$REQUESTED_PATH" == *$'\n'* || "$REQUESTED_PATH" == *$'\r'* ]]; then
    ca_error "작업 경로는 필수이며 줄바꿈을 포함할 수 없습니다."
    exit 2
fi

# Git Bash에서 전달된 C:\ 경로도 Bash가 사용할 수 있는 POSIX 경로로 바꾼다.
if [[ "$REQUESTED_PATH" == [A-Za-z]:\\* ]] && command -v cygpath >/dev/null 2>&1; then
    REQUESTED_PATH="$(cygpath -u "$REQUESTED_PATH")"
fi
if [[ ! -d "$REQUESTED_PATH" ]]; then
    ca_error "작업 경로가 존재하지 않거나 디렉터리가 아닙니다: $REQUESTED_PATH"
    exit 2
fi
WORK_FILE_PATH="$(cd -- "$REQUESTED_PATH" && pwd -P)"
if (( ${#WORK_FILE_PATH} > 750 )); then
    ca_error "정규화된 작업 경로가 로그 테이블의 750자 제한을 초과합니다."
    exit 2
fi
ca_info "수집 범위: src=${SRC_SERVER}, tgt=${TGT_SERVER}, biz=${BIZ_SE_CD}, path=${WORK_FILE_PATH}"

# 스크립트 및 코드 구성이 동일한 DB 연결 정책을 사용한다.
ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database

# 현재 설계에서 수집하는 파일 유형을 고정해 임의 확장자가 로그에 유입되지 않게 한다.
FILE_LIST="${CA_TEMP_DIR}/source_files.list"
find "$WORK_FILE_PATH" -type f \
    \( -name '*.sh' -o -name '*.ts' -o -name '*.sql' \) \
    -print0 > "$FILE_LIST"

# 파일이 하나도 없을 때 기존 자료를 지우지 않도록 DML 생성 전에 중단한다.
FILE_COUNT=0
while IFS= read -r -d '' _; do
    ((FILE_COUNT += 1))
done < "$FILE_LIST"
if (( FILE_COUNT == 0 )); then
    ca_error "작업 경로에서 수집 대상 .sh/.ts/.sql 파일을 찾지 못했습니다. 기존 데이터는 유지했습니다."
    exit 1
fi
ca_info "수집 대상 파일: ${FILE_COUNT}개"

# 스코프에 필요한 문자열 표현식을 미리 만들어 반복 인코딩과 SQL 인젝션을 피한다.
SRC_SQL="$(ca_sql_text "$SRC_SERVER")"
TGT_SQL="$(ca_sql_text "$TGT_SERVER")"
BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
PATH_SQL="$(ca_sql_text "$WORK_FILE_PATH")"
PATH_PREFIX="${WORK_FILE_PATH%/}/"
[[ "$WORK_FILE_PATH" == "/" ]] && PATH_PREFIX="/"
PATH_PREFIX_SQL="$(ca_sql_text "$PATH_PREFIX")"

# 재수집 때 대상 범위의 종속성부터 지우고 로그를 교체하되, 한 트랜잭션으로 처리한다.
cat > "$CA_SQL_FILE" <<SQL
START TRANSACTION;
DELETE D
  FROM rsync_terastream_deps D
  JOIN rsync_terastream_logs L ON L.id = D.log_id
 WHERE L.src_server = ${SRC_SQL}
   AND L.tgt_server = ${TGT_SQL}
   AND L.biz_se_cd = ${BIZ_SQL}
   AND (L.file_path = ${PATH_SQL}
        OR LEFT(L.file_path, CHAR_LENGTH(${PATH_PREFIX_SQL})) = ${PATH_PREFIX_SQL});
DELETE FROM rsync_terastream_logs
 WHERE src_server = ${SRC_SQL}
   AND tgt_server = ${TGT_SQL}
   AND biz_se_cd = ${BIZ_SQL}
   AND (file_path = ${PATH_SQL}
        OR LEFT(file_path, CHAR_LENGTH(${PATH_PREFIX_SQL})) = ${PATH_PREFIX_SQL});
SQL

# 반복되는 INSERT를 묶어 DB 호출 횟수를 줄이며 파일 본문은 SQL에서 Base64로 복원한다.
INSERT_BATCH_SIZE=50
BATCH_COUNT=0
INSERTED_COUNT=0
while IFS= read -r -d '' filepath; do
    filename="$(basename -- "$filepath")"
    file_dir="$(dirname -- "$filepath")"
    file_ext="${filename##*.}"
    file_ext="${file_ext,,}"
    file_size="$(stat -c '%s' -- "$filepath")"
    line_count="$(wc -l < "$filepath" | tr -d '[:space:]')"

    # 인코딩 결과에는 SQL 따옴표가 없으므로 원문 코드의 인용부호와 줄바꿈도 안전하다.
    content_b64="$(base64 < "$filepath" | tr -d '\r\n')"
    dir_sql="$(ca_sql_text "$file_dir")"
    name_sql="$(ca_sql_text "$filename")"
    ext_sql="$(ca_sql_text "$file_ext")"

    if (( BATCH_COUNT == 0 )); then
        printf 'INSERT INTO rsync_terastream_logs\n' >> "$CA_SQL_FILE"
        printf '    (src_server, tgt_server, biz_se_cd, file_path, file_name, file_ext,\n' >> "$CA_SQL_FILE"
        printf '     file_content, line_count, file_size, synced_at)\nVALUES\n' >> "$CA_SQL_FILE"
    else
        printf ',\n' >> "$CA_SQL_FILE"
    fi
    printf '    (%s, %s, %s, %s, %s, %s, FROM_BASE64('\''%s'\''), %s, %s, NOW())' \
        "$SRC_SQL" "$TGT_SQL" "$BIZ_SQL" "$dir_sql" "$name_sql" "$ext_sql" \
        "$content_b64" "$line_count" "$file_size" >> "$CA_SQL_FILE"

    ((BATCH_COUNT += 1))
    ((INSERTED_COUNT += 1))
    if (( BATCH_COUNT >= INSERT_BATCH_SIZE )); then
        printf ';\n' >> "$CA_SQL_FILE"
        BATCH_COUNT=0
        ca_info "수집 SQL 생성: ${INSERTED_COUNT}/${FILE_COUNT}"
    fi
done < "$FILE_LIST"

# 마지막 묶음은 크기가 작더라도 반드시 문장을 닫는다.
if (( BATCH_COUNT > 0 )); then
    printf ';\n' >> "$CA_SQL_FILE"
fi
printf 'COMMIT;\n' >> "$CA_SQL_FILE"

# 파일 스캔과 SQL 생성이 모두 끝난 뒤 DB에 한 번 연결해 일괄 반영한다.
ca_info "DB에 ${INSERTED_COUNT}개 파일을 일괄 반영합니다."
if ! ca_execute_sql_file; then
    ca_error "수집 DB 반영에 실패했습니다. 위 DB 오류와 접속 정보를 확인해 주세요."
    exit 1
fi
ca_info "소스 수집이 완료되었습니다."
