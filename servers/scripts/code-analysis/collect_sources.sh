#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

usage() {
    cat <<'USAGE'
사용법:
  collect_sources.sh [-d] <src_server> <tgt_server> <biz_se_cd> <work_file_path>
옵션:
  -d    디버그 모드. 종료 후 임시/복구 파일을 삭제하지 않음.
USAGE
}

CA_DEBUG=0
while getopts "dh" opt; do
    case "$opt" in
        d) CA_DEBUG=1 ;;
        h) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done
shift $((OPTIND - 1))

if (( $# != 4 )); then usage >&2; exit 2; fi

ca_load_config
ca_init_logging
trap 'ca_unexpected_error "$?" "$LINENO"' ERR
ca_info "소스 수집 시작: script=${0##*/}, pid=$$ (디버그: ${CA_DEBUG})"

SRC_SERVER="$1"
TGT_SERVER="$2"
BIZ_SE_CD="$3"
REQUESTED_PATH="$4"
WORK_FILE_PATH="$(cd -- "$REQUESTED_PATH" && pwd -P)"

ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database

LOG_DIR="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
CA_SQL_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.sql"
CA_STATE_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.state"

FILE_LIST="${CA_TEMP_DIR}/source_files.list"
TARGET_EXTS="${TARGET_EXTENSIONS:-sh,ts,sql}"
IFS=',' read -r -a ext_array <<< "$TARGET_EXTS"
find_args=()
for ext in "${ext_array[@]}"; do
    ext="${ext//[[:space:]]/}"
    [[ -n "$ext" ]] && { (( ${#find_args[@]} > 0 )) && find_args+=("-o"); find_args+=("-name" "*.$ext"); }
done
find "$WORK_FILE_PATH" -type f \( "${find_args[@]}" \) -print0 | sort -z > "$FILE_LIST"

TOTAL_FILES=0
while IFS= read -r -d '' _; do ((TOTAL_FILES += 1)); done < "$FILE_LIST"
if (( TOTAL_FILES == 0 )); then ca_error "수집 대상이 없습니다."; exit 1; fi

SRC_SQL="$(ca_sql_text "$SRC_SERVER")"
TGT_SQL="$(ca_sql_text "$TGT_SERVER")"
BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
PATH_SQL="$(ca_sql_text "$WORK_FILE_PATH")"
PATH_PREFIX="${WORK_FILE_PATH%/}/"
[[ "$WORK_FILE_PATH" == "/" ]] && PATH_PREFIX="/"
PATH_PREFIX_SQL="$(ca_sql_text "$PATH_PREFIX")"

LAST_COUNT=0
if [[ -f "$CA_STATE_FILE" ]]; then
    LAST_COUNT=$(cat "$CA_STATE_FILE")
    ca_info "이전 상태 발견: ${LAST_COUNT}번째 파일부터 이어서(Resume) 수집합니다."
    printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
else
    ca_info "새로운 작업을 시작합니다."
    cat > "$CA_SQL_FILE" <<SQL
START TRANSACTION;
DELETE D FROM rsync_terastream_deps D JOIN rsync_terastream_logs L ON L.id = D.log_id WHERE L.src_server = ${SRC_SQL} AND L.tgt_server = ${TGT_SQL} AND L.biz_se_cd = ${BIZ_SQL} AND (L.file_path = ${PATH_SQL} OR LEFT(L.file_path, CHAR_LENGTH(${PATH_PREFIX_SQL})) = ${PATH_PREFIX_SQL});
DELETE FROM rsync_terastream_logs WHERE src_server = ${SRC_SQL} AND tgt_server = ${TGT_SQL} AND biz_se_cd = ${BIZ_SQL} AND (file_path = ${PATH_SQL} OR LEFT(file_path, CHAR_LENGTH(${PATH_PREFIX_SQL})) = ${PATH_PREFIX_SQL});
SQL
fi

CURRENT_INDEX=0
START_TIME=$(date +%s)
PROCESSED_LOG_COUNT=0
SQL_CHUNK_COUNT=0
SKIPPED_EMPTY_COUNT=0

while IFS= read -r -d '' filepath; do
    ((CURRENT_INDEX += 1))
    if (( CURRENT_INDEX <= LAST_COUNT )); then continue; fi

    file_size="$(stat -c '%s' -- "$filepath")"

    if (( file_size == 0 )); then
        ((SKIPPED_EMPTY_COUNT += 1))
        ((PROCESSED_LOG_COUNT += 1))
        echo "$CURRENT_INDEX" > "$CA_STATE_FILE"
        continue
    fi

    filename="$(basename -- "$filepath")"
    file_dir="$(dirname -- "$filepath")"
    file_ext="${filename##*.}"
    file_ext="${file_ext,,}"
    line_count="$(wc -l < "$filepath" | tr -d '[:space:]')"

    content_b64="$(ca_to_utf8 < "$filepath" | base64 | tr -d '\r\n')"
    dir_sql="$(ca_sql_text "$file_dir")"
    name_sql="$(ca_sql_text "$filename")"
    ext_sql="$(ca_sql_text "$file_ext")"

    file_sql_buffer="INSERT INTO rsync_terastream_logs (src_server, tgt_server, biz_se_cd, file_path, file_name, file_ext, file_content, line_count, file_size, synced_at) "
    file_sql_buffer+="SELECT ${SRC_SQL}, ${TGT_SQL}, ${BIZ_SQL}, ${dir_sql}, ${name_sql}, ${ext_sql}, CONVERT(FROM_BASE64('${content_b64}') USING utf8mb4), ${line_count}, ${file_size}, NOW() FROM DUAL "
    file_sql_buffer+="WHERE NOT EXISTS (SELECT 1 FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND file_path = ${dir_sql} AND file_name = ${name_sql});\n"
    
    printf '%b' "$file_sql_buffer" >> "$CA_SQL_FILE"
    echo "$CURRENT_INDEX" > "$CA_STATE_FILE"
    ((PROCESSED_LOG_COUNT += 1))
    ((SQL_CHUNK_COUNT += 1))

    if (( SQL_CHUNK_COUNT >= 2000 )); then
        printf 'COMMIT;\n' >> "$CA_SQL_FILE"
        ca_execute_sql_file "$CA_SQL_FILE" "KEEP_STATE" || exit 1
        printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
        SQL_CHUNK_COUNT=0
    fi

    if (( PROCESSED_LOG_COUNT % 10 == 0 || CURRENT_INDEX == TOTAL_FILES )); then
        NOW=$(date +%s)
        ELAPSED=$((NOW - START_TIME)); (( ELAPSED == 0 )) && ELAPSED=1
        PERCENT=$(( CURRENT_INDEX * 100 / TOTAL_FILES ))
        SPEED=$(( PROCESSED_LOG_COUNT / ELAPSED )); (( SPEED == 0 )) && SPEED=1
        REMAINING_FILES=$(( TOTAL_FILES - CURRENT_INDEX ))
        ETA_SEC=$(( REMAINING_FILES / SPEED ))
        
        printf -v ELAPSED_STR '%02d:%02d:%02d' $((ELAPSED/3600)) $(( (ELAPSED%3600)/60 )) $((ELAPSED%60))
        printf -v ETA_STR '%02d:%02d:%02d' $((ETA_SEC/3600)) $(( (ETA_SEC%3600)/60 )) $((ETA_SEC%60))
        printf '\r[진행률: %3d%%] (%d/%d) | 속도: %d개/초 | 경과: %s | 잔여: %s' "$PERCENT" "$CURRENT_INDEX" "$TOTAL_FILES" "$SPEED" "$ELAPSED_STR" "$ETA_STR"
    fi
done < "$FILE_LIST"
printf '\n'

if (( SQL_CHUNK_COUNT > 0 )); then
    printf 'COMMIT;\n' >> "$CA_SQL_FILE"
    ca_execute_sql_file "$CA_SQL_FILE" "DELETE_STATE" || exit 1
else
    rm -f "$CA_SQL_FILE"; [[ -f "$CA_STATE_FILE" ]] && rm -f "$CA_STATE_FILE"
fi

ca_info "소스 수집이 완료되었습니다. (빈 파일 제외: ${SKIPPED_EMPTY_COUNT}건)"
